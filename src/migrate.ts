import { Client } from 'pg';
import { readFileSync } from 'fs';
import { join } from 'path';

/** One-off migration task (ECS). Connects as RDS master; creates the RLS-enforced app role; applies schema once. */
async function main() {
  const c = new Client({ connectionString: process.env.ADMIN_DATABASE_URL });
  await c.connect();
  const appPw = process.env.APP_DB_PASSWORD!;
  const r = await c.query(`SELECT 1 FROM pg_roles WHERE rolname='tenantflow_app'`);
  if (!r.rowCount) await c.query(`CREATE ROLE tenantflow_app LOGIN PASSWORD ${c.escapeLiteral(appPw)} NOSUPERUSER NOBYPASSRLS`);
  else await c.query(`ALTER ROLE tenantflow_app PASSWORD ${c.escapeLiteral(appPw)}`);
  const t = await c.query(`SELECT to_regclass('public.tenants') AS t`);
  if (!t.rows[0].t) {
    await c.query(readFileSync(join(__dirname, '..', 'db', 'init', '01-schema.sql'), 'utf8'));
    console.log('schema applied');
  } else console.log('schema already present');
  const bypass = await c.query(`SELECT rolbypassrls FROM pg_roles WHERE rolname=current_user`);
  console.log('admin role bypasses RLS:', bypass.rows[0].rolbypassrls);
  await c.end();
}
main().catch((e) => { console.error(e); process.exit(1); });
