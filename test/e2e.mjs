// T1–T12 tenant-isolation & security suite. Needs: API running, Postgres (both roles), Redis, and (for T8) SQS + worker.
// Env: API_URL, DATABASE_URL, ADMIN_DATABASE_URL, JWT_SECRET, STRIPE_WEBHOOK_SECRET, [SKIP_AUDIT=1]
import pg from 'pg';
import jwt from 'jsonwebtoken';
import Stripe from 'stripe';
import { writeFileSync, mkdirSync } from 'fs';

const API = process.env.API_URL || 'http://localhost:3000';
const app = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
const admin = new pg.Pool({ connectionString: process.env.ADMIN_DATABASE_URL });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rnd = () => Math.random().toString(36).slice(2, 10);

async function call(path, { method = 'GET', token, body, cookie } = {}) {
  const res = await fetch(API + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }), ...(cookie && { cookie }) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = text; }
  const sc = res.headers.get('set-cookie');
  return { status: res.status, json, headers: res.headers, cookie: sc ? sc.split(';')[0] : undefined };
}
async function tenant(name) {
  const email = `${name}-${rnd()}@test.io`;
  const r = await call('/api/v1/auth/register', { method: 'POST', body: { tenantName: name, email, password: 'password123' } });
  if (r.status !== 201) throw new Error(`register failed ${r.status} ${JSON.stringify(r.json)}`);
  const p = jwt.decode(r.json.accessToken);
  return { token: r.json.accessToken, cookie: r.cookie, tenantId: p.tenant_id, userId: p.sub, email };
}
async function doc(t, title = 'doc') { const r = await call('/api/v1/documents', { method: 'POST', token: t.token, body: { title } }); if (r.status !== 201) throw new Error('doc create ' + r.status); return r.json; }

const results = [];
async function T(id, dim, desc, fn) {
  if (fn === null) { results.push({ id, dim, desc, result: 'SKIP' }); return; }
  try { await fn(); results.push({ id, dim, desc, result: 'PASS' }); }
  catch (e) { results.push({ id, dim, desc, result: 'FAIL', err: e.message }); }
}
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m}: expected ${b}, got ${a}`); };

const A = await tenant('tenantA'); const B = await tenant('tenantB');
const docA = await doc(A, 'A-secret'); const docB = await doc(B, 'B-secret');

await T('T1', 'RLS Isolation', 'Direct SQL select without session var -> 0 rows (default deny)', async () => {
  const total = (await admin.query('SELECT count(*)::int c FROM documents')).rows[0].c;
  if (total < 2) throw new Error('fixture missing');
  eq((await app.query('SELECT count(*)::int c FROM documents')).rows[0].c, 0, 'rows without tenant');
});
await T('T2', 'RLS Isolation', 'Tenant A context queries Tenant B UUID -> 0 rows; cross-tenant write rejected', async () => {
  const c = await app.connect();
  try {
    await c.query('BEGIN'); await c.query(`SELECT set_config('app.current_tenant_id',$1,true)`, [A.tenantId]);
    eq((await c.query('SELECT 1 FROM documents WHERE id=$1', [docB.id])).rowCount, 0, 'B doc visible');
    eq((await c.query('SELECT 1 FROM documents WHERE tenant_id<>$1', [A.tenantId])).rowCount, 0, 'foreign rows');
    let code; try { await c.query('INSERT INTO documents(tenant_id,title) VALUES ($1,$2)', [B.tenantId, 'evil']); } catch (e) { code = e.code; }
    eq(code, '42501', 'WITH CHECK violation code');
  } finally { await c.query('ROLLBACK'); c.release(); }
});
await T('T3', 'Cross-Tenant IDOR', 'Tenant A JWT GET Tenant B doc -> 404', async () => {
  eq((await call(`/api/v1/documents/${docB.id}`, { token: A.token })).status, 404, 'status');
});
await T('T4', 'RBAC', 'Member DELETE document -> 403; viewer POST -> 403; member POST -> 201', async () => {
  const mk = async (role) => {
    const email = `${role}-${rnd()}@test.io`;
    eq((await call('/api/v1/users', { method: 'POST', token: A.token, body: { email, password: 'password123', role } })).status, 201, 'create ' + role);
    return (await call('/api/v1/auth/login', { method: 'POST', body: { email, password: 'password123' } })).json.accessToken;
  };
  const m = await mk('member'), v = await mk('viewer');
  eq((await call(`/api/v1/documents/${docA.id}`, { method: 'DELETE', token: m })).status, 403, 'member delete');
  eq((await call('/api/v1/documents', { method: 'POST', token: v, body: { title: 'x' } })).status, 403, 'viewer post');
  eq((await call('/api/v1/documents', { method: 'POST', token: m, body: { title: 'x' } })).status, 201, 'member post');
});
await T('T5', 'JWT Security', 'Expired access token -> 401', async () => {
  const expired = jwt.sign({ sub: A.userId, tenant_id: A.tenantId, role: 'owner' }, process.env.JWT_SECRET, { expiresIn: -10 });
  eq((await call('/api/v1/documents', { token: expired })).status, 401, 'status');
  eq((await call('/api/v1/documents')).status, 401, 'no token');
});
await T('T6', 'Refresh Family', 'Reused refresh token R1 -> family revoked, 401', async () => {
  const t = await tenant('tenantR'); const r1 = t.cookie;
  const r2 = await call('/api/v1/auth/refresh', { method: 'POST', cookie: r1 });
  eq(r2.status, 200, 'first rotation');
  eq((await call('/api/v1/auth/refresh', { method: 'POST', cookie: r1 })).status, 401, 'replay R1');
  eq((await call('/api/v1/auth/refresh', { method: 'POST', cookie: r2.cookie })).status, 401, 'R2 after family revoke');
});
await T('T7', 'Rate Limiting', 'Burst > capacity -> HTTP 429 with Retry-After; other tenant unaffected', async () => {
  const noisy = await tenant('noisy'); const calm = await tenant('calm');
  const rs = await Promise.all(Array.from({ length: 250 }, () => call('/api/v1/documents', { token: noisy.token })));
  const limited = rs.filter((r) => r.status === 429);
  if (!limited.length) throw new Error('no 429 observed');
  if (!limited[0].headers.get('retry-after')) throw new Error('missing Retry-After');
  eq((await call('/api/v1/documents', { token: calm.token })).status, 200, 'neighbor request');
});
await T('T8', 'Audit Pipeline', '30 API writes all reach audit_logs via SQS + worker, none dropped', process.env.SKIP_AUDIT ? null : async () => {
  const t = await tenant('audit');
  await Promise.all(Array.from({ length: 30 }, (_, i) => call('/api/v1/documents', { method: 'POST', token: t.token, body: { title: 'a' + i } })));
  let n = 0;
  for (let i = 0; i < 30 && n < 30; i++) { await sleep(1000); n = (await admin.query(`SELECT count(*)::int c FROM audit_logs WHERE tenant_id=$1 AND action='POST'`, [t.tenantId])).rows[0].c; }
  eq(n, 30, 'audit rows');
});
await T('T9', 'Stripe Idempotency', '5 concurrent duplicate webhooks -> processed exactly once, all 200', async () => {
  const t = await tenant('stripe'); const id = 'evt_' + rnd();
  const payload = JSON.stringify({ id, object: 'event', type: 'customer.subscription.created', data: { object: { id: 'sub_' + rnd(), object: 'subscription', customer: 'cus_' + rnd(), status: 'active', metadata: { tenant_id: t.tenantId }, items: { data: [{ price: { lookup_key: 'pro' } }] } } } });
  const header = Stripe.webhooks.generateTestHeaderString({ payload, secret: process.env.STRIPE_WEBHOOK_SECRET });
  const send = () => fetch(API + '/api/v1/billing/webhook', { method: 'POST', headers: { 'content-type': 'application/json', 'stripe-signature': header }, body: payload });
  const rs = await Promise.all(Array.from({ length: 5 }, send));
  for (const r of rs) eq(r.status, 200, 'webhook status');
  const bodies = await Promise.all(rs.map((r) => r.json()));
  eq(bodies.filter((b) => b.duplicate).length, 4, 'duplicates acknowledged');
  const rows = (await admin.query(`SELECT status FROM stripe_processed_events WHERE event_id=$1`, [id])).rows;
  eq(rows.length, 1, 'event rows'); eq(rows[0].status, 'PROCESSED', 'event status');
  eq((await admin.query(`SELECT subscription_status s FROM tenants WHERE id=$1`, [t.tenantId])).rows[0].s, 'active', 'tenant updated');
  const bad = await fetch(API + '/api/v1/billing/webhook', { method: 'POST', headers: { 'content-type': 'application/json', 'stripe-signature': 't=1,v1=bad' }, body: payload });
  eq(bad.status, 400, 'bad signature');
});
await T('T10', 'Pool Hygiene', 'Reused pooled connection carries no tenant setting', async () => {
  let c = await app.connect();
  await c.query('BEGIN'); await c.query(`SELECT set_config('app.current_tenant_id',$1,true)`, [A.tenantId]); await c.query('COMMIT'); c.release();
  c = await app.connect(); // pool max=1 -> same physical connection
  const v = (await c.query(`SELECT current_setting('app.current_tenant_id', true) v`)).rows[0].v;
  const n = (await c.query('SELECT count(*)::int c FROM documents')).rows[0].c; c.release();
  if (v) throw new Error('leaked setting ' + v); eq(n, 0, 'rows visible on reused conn');
});
await T('T11', 'Injection', 'SQLi payloads in search filter are inert', async () => {
  const before = (await admin.query('SELECT count(*)::int c FROM documents')).rows[0].c;
  for (const p of [`'; DROP TABLE documents; --`, `' OR '1'='1`, `%' UNION SELECT * FROM users --`]) {
    const r = await call('/api/v1/documents?q=' + encodeURIComponent(p), { token: A.token });
    eq(r.status, 200, 'status'); eq(r.json.length, 0, 'rows for payload');
  }
  eq((await admin.query('SELECT count(*)::int c FROM documents')).rows[0].c, before, 'table intact');
});
await T('T12', 'Concurrency Lock', '20 concurrent updates of one doc serialize (versions 2..21, no lost update)', async () => {
  const d = await doc(A, 'contended');
  const rs = await Promise.all(Array.from({ length: 20 }, (_, i) => call(`/api/v1/documents/${d.id}`, { method: 'PATCH', token: A.token, body: { title: 'v' + i } })));
  for (const r of rs) eq(r.status, 200, 'patch status');
  const vs = rs.map((r) => r.json.version).sort((a, b) => a - b);
  eq(vs.join(','), Array.from({ length: 20 }, (_, i) => i + 2).join(','), 'version sequence');
});

const icon = { PASS: '✅', FAIL: '❌', SKIP: '⏭️' };
let md = '| ID | Dimension | Scenario | Result |\n|---|---|---|---|\n' + results.map((r) => `| ${r.id} | ${r.dim} | ${r.desc} | ${r.result}${r.err ? ' — ' + r.err : ''} |`).join('\n') + '\n';
results.forEach((r) => console.log(`${icon[r.result]} ${r.id} ${r.dim}: ${r.desc}${r.err ? '\n     ' + r.err : ''}`));
mkdirSync('results', { recursive: true }); writeFileSync('results/e2e.md', md);
await app.end(); await admin.end();
process.exit(results.some((r) => r.result === 'FAIL') ? 1 : 0);
