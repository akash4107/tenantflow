import { CanActivate, ExecutionContext, HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import Redis from 'ioredis';
import { readFileSync } from 'fs';
import { join } from 'path';
import { REDIS } from '../db/redis.module';

const SCRIPT = readFileSync(join(__dirname, 'token-bucket.lua'), 'utf8');

/** Per-tenant token bucket (per-IP for unauthenticated routes). Atomic via Lua. Fails open if Redis is down. */
@Injectable()
export class RateLimitGuard implements CanActivate {
  private cap = Number(process.env.RL_CAPACITY || 100);
  private rate = Number(process.env.RL_REFILL_PER_SEC || 10);
  constructor(@Inject(REDIS) private redis: Redis) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest();
    const res = ctx.switchToHttp().getResponse();
    const id = req.user?.tenantId ? `t:${req.user.tenantId}` : `ip:${req.ip}`;
    let out: [number, number];
    try {
      out = (await this.redis.eval(SCRIPT, 1, `ratelimit:${id}`, this.cap, this.rate / 1000, Date.now(), 1)) as [number, number];
    } catch { return true; }
    res.setHeader('X-RateLimit-Remaining', out[1]);
    if (out[0] === 1) return true;
    const retry = Math.max(1, Math.ceil(1 / this.rate));
    res.setHeader('Retry-After', retry);
    throw new HttpException('Too Many Requests', HttpStatus.TOO_MANY_REQUESTS);
  }
}
