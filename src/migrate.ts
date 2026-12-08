import { Client } from 'pg';
import { readFileSync } from 'fs';
import { join } from 'path';

/** One-off migration task. Verifies the privileged role, creates the app role, and applies schema once. */
async function main() {
  const appPw = process.env.APP_DB_PASSWORD;
  if (!appPw) throw new Error('APP_DB_PASSWORD is required');
  const c = new Client({ connectionString: process.env.ADMIN_DATABASE_URL });
  await c.connect();
  try {
    const bypass = await c.query(`
      SELECT r.rolbypassrls OR EXISTS (
        SELECT 1 FROM pg_roles n
        WHERE n.rolname = 'neon_superuser'
          AND pg_has_role(r.oid, n.oid, 'MEMBER')
      ) AS bypass
      FROM pg_roles r
      WHERE r.oid = (SELECT oid FROM pg_roles WHERE rolname = current_user)
    `);
    if (!bypass.rows[0]?.bypass) throw new Error('ADMIN_DATABASE_URL role must bypass RLS');

    const r = await c.query(`SELECT 1 FROM pg_roles WHERE rolname='tenantflow_app'`);
    if (!r.rowCount) await c.query(`CREATE ROLE tenantflow_app LOGIN PASSWORD ${c.escapeLiteral(appPw)} NOSUPERUSER NOBYPASSRLS`);
    else await c.query(`ALTER ROLE tenantflow_app LOGIN PASSWORD ${c.escapeLiteral(appPw)} NOSUPERUSER NOBYPASSRLS`);
    const t = await c.query(`SELECT to_regclass('public.tenants') AS t`);
    if (!t.rows[0].t) {
      await c.query(readFileSync(join(__dirname, '..', 'db', 'init', '01-schema.sql'), 'utf8'));
      console.log('schema applied');
    } else console.log('schema already present');
    console.log('admin role bypasses RLS:', bypass.rows[0].bypass);
  } finally {
    await c.end();
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
