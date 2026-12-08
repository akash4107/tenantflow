import { BadRequestException, Body, Controller, ForbiddenException, Get, Post, Req } from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { DbService } from '../db/db.service';
import { MinRole } from '../common/auth.types';

@Controller('api/v1/users')
export class UsersController {
  constructor(private db: DbService) {}

  @Get() @MinRole('admin')
  async list() { return (await this.db.q(`SELECT id,email,role FROM users ORDER BY created_at`)).rows; }

  /** Invite/create a workspace user. Only owners can create admins; owners cannot be created. */
  @Post() @MinRole('admin')
  async create(@Body() b: any, @Req() req: any) {
    if (!['admin', 'member', 'viewer'].includes(b?.role) || !b?.email || (b.password ?? '').length < 8) throw new BadRequestException('email, password(>=8), role(admin|member|viewer) required');
    if (b.role === 'admin' && req.user.role !== 'owner') throw new ForbiddenException();
    const hash = await bcrypt.hash(b.password, 10);
    const r = await this.db.q(
      `INSERT INTO users(tenant_id,email,password_hash,role) VALUES (current_setting('app.current_tenant_id')::uuid,$1,$2,$3) RETURNING id,email,role`,
      [String(b.email).toLowerCase(), hash, b.role]);
    return r.rows[0];
  }
}
