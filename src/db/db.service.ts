import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { Pool, PoolClient, QueryResult, QueryResultRow } from 'pg';
import { AsyncLocalStorage } from 'async_hooks';

export const tenantStore = new AsyncLocalStorage<{ client: PoolClient }>();

@Injectable()
export class DbService implements OnModuleDestroy {
  /** RLS-enforced role. */
  private appPool = new Pool({ connectionString: process.env.DATABASE_URL, max: Number(process.env.PG_POOL_MAX) || 20 });
  /** BYPASSRLS role: only for auth lookups, webhooks, audit worker. */
  private adminPool = new Pool({ connectionString: process.env.ADMIN_DATABASE_URL, max: Number(process.env.ADMIN_PG_POOL_MAX) || 10 });

  /** Run fn inside a transaction bound to the tenant. set_config(..., true) == SET LOCAL, but parameterized (no SQL injection). */
  async tenantTx<T>(tenantId: string, fn: () => Promise<T>): Promise<T> {
    const client = await this.appPool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.current_tenant_id', $1, true)`, [tenantId]);
      const out = await tenantStore.run({ client }, fn);
      await client.query('COMMIT');
      return out;
    } catch (e) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw e;
    } finally {
      client.release();
    }
  }

  /** Query inside the current tenant transaction (RLS applies). */
  q<R extends QueryResultRow = any>(text: string, params: any[] = []): Promise<QueryResult<R>> {
    const s = tenantStore.getStore();
    if (!s) throw new Error('No tenant transaction in context');
    return s.client.query<R>(text, params);
  }

  admin<R extends QueryResultRow = any>(text: string, params: any[] = []): Promise<QueryResult<R>> {
    return this.adminPool.query<R>(text, params);
  }

  async adminTx<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
    const c = await this.adminPool.connect();
    try {
      await c.query('BEGIN');
      const out = await fn(c);
      await c.query('COMMIT');
      return out;
    } catch (e) {
      await c.query('ROLLBACK').catch(() => undefined);
      throw e;
    } finally {
      c.release();
    }
  }

  async onModuleDestroy() { await Promise.all([this.appPool.end(), this.adminPool.end()]); }
}
