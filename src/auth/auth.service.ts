import { Inject, Injectable, UnauthorizedException, BadRequestException } from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import * as jwt from 'jsonwebtoken';
import { randomUUID, randomBytes } from 'crypto';
import Redis from 'ioredis';
import { DbService } from '../db/db.service';
import { REDIS } from '../db/redis.module';

const REFRESH_TTL = 7 * 24 * 3600;

@Injectable()
export class AuthService {
  constructor(private db: DbService, @Inject(REDIS) private redis: Redis) {}

  async register(tenantName: string, email: string, password: string) {
    if (!tenantName || !email || !password || password.length < 8) throw new BadRequestException('tenantName, email, password(>=8) required');
    const hash = await bcrypt.hash(password, 10);
    const user = await this.db.adminTx(async (c) => {
      const t = await c.query(`INSERT INTO tenants(name) VALUES ($1) RETURNING id`, [tenantName]);
      try {
        const u = await c.query(
          `INSERT INTO users(tenant_id,email,password_hash,role) VALUES ($1,$2,$3,'owner') RETURNING id, tenant_id, role`,
          [t.rows[0].id, email.toLowerCase(), hash]);
        return u.rows[0];
      } catch (e: any) { if (e.code === '23505') throw new BadRequestException('Email already registered'); throw e; }
    });
    return this.issue(user.id, user.tenant_id, user.role, randomUUID());
  }

  async login(email: string, password: string) {
    const r = await this.db.admin(`SELECT id, tenant_id, role, password_hash FROM users WHERE email=$1`, [(email || '').toLowerCase()]);
    const u = r.rows[0];
    if (!u || !(await bcrypt.compare(password || '', u.password_hash))) throw new UnauthorizedException('Invalid credentials');
    return this.issue(u.id, u.tenant_id, u.role, randomUUID());
  }

  /** Rotation + reuse detection: replaying a used token revokes the whole family. */
  async refresh(token: string) {
    const [family, jti] = (token || '').split('.');
    if (!family || !jti) throw new UnauthorizedException();
    if (await this.redis.exists(`rt:used:${jti}`)) { await this.revokeFamily(family); throw new UnauthorizedException('Token reuse detected'); }
    const raw = await this.redis.get(`rt:${jti}`);
    if (!raw) throw new UnauthorizedException();
    const meta = JSON.parse(raw);
    await this.redis.multi().set(`rt:used:${jti}`, '1', 'EX', REFRESH_TTL).del(`rt:${jti}`).exec();
    const r = await this.db.admin(`SELECT role FROM users WHERE id=$1`, [meta.userId]);
    if (!r.rows[0]) { await this.revokeFamily(family); throw new UnauthorizedException(); }
    return this.issue(meta.userId, meta.tenantId, r.rows[0].role, family);
  }

  async logout(token: string) {
    const [family] = (token || '').split('.');
    if (family) await this.revokeFamily(family);
  }

  private async revokeFamily(family: string) {
    const jtis = await this.redis.smembers(`rt:family:${family}`);
    const m = this.redis.multi();
    jtis.forEach((j) => m.del(`rt:${j}`));
    m.del(`rt:family:${family}`);
    await m.exec();
  }

  private async issue(userId: string, tenantId: string, role: string, family: string) {
    const accessToken = jwt.sign({ sub: userId, tenant_id: tenantId, role }, process.env.JWT_SECRET!, { expiresIn: '15m' });
    const jti = randomBytes(24).toString('hex');
    await this.redis.multi()
      .set(`rt:${jti}`, JSON.stringify({ userId, tenantId }), 'EX', REFRESH_TTL)
      .sadd(`rt:family:${family}`, jti)
      .expire(`rt:family:${family}`, REFRESH_TTL)
      .exec();
    return { accessToken, refreshToken: `${family}.${jti}` };
  }
}
