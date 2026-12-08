import { BadRequestException, Body, Controller, Delete, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { DbService } from '../db/db.service';
import { MinRole } from '../common/auth.types';

/** Note: no `WHERE tenant_id = ...` anywhere. Isolation is enforced by Postgres RLS. */
@Controller('api/v1/documents')
export class DocumentsController {
  constructor(private db: DbService) {}

  @Get() @MinRole('viewer')
  async list(@Query('q') q?: string) {
    const r = await this.db.q(
      `SELECT id,title,version,created_at FROM documents
       WHERE ($1::text IS NULL OR title ILIKE '%' || $1 || '%') ORDER BY created_at DESC LIMIT 100`, [q ?? null]);
    return r.rows;
  }

  @Get(':id') @MinRole('viewer')
  async get(@Param('id', ParseUUIDPipe) id: string) {
    const r = await this.db.q(`SELECT * FROM documents WHERE id=$1`, [id]);
    if (!r.rows[0]) throw new NotFoundException();
    return r.rows[0];
  }

  @Post() @MinRole('member')
  async create(@Body() b: any, @Req() req: any) {
    if (!b?.title) throw new BadRequestException('title required');
    const r = await this.db.q(
      `INSERT INTO documents(tenant_id,title,body,created_by) VALUES (current_setting('app.current_tenant_id')::uuid,$1,$2,$3) RETURNING *`,
      [b.title, b.body ?? '', req.user.userId]);
    return r.rows[0];
  }

  /** The UPDATE takes a row lock, so concurrent writers serialize and each gets a distinct version. */
  @Patch(':id') @MinRole('member')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body() b: any) {
    const r = await this.db.q(
      `UPDATE documents SET title=COALESCE($2,title), body=COALESCE($3,body), version=version+1 WHERE id=$1 RETURNING *`,
      [id, b?.title ?? null, b?.body ?? null]);
    if (!r.rows[0]) throw new NotFoundException();
    return r.rows[0];
  }

  @Delete(':id') @MinRole('admin')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    const r = await this.db.q(`DELETE FROM documents WHERE id=$1`, [id]);
    if (!r.rowCount) throw new NotFoundException();
    return { deleted: true };
  }
}
