// Usage: k6 run -e BASE_URL=https://... -e VUS=500 load/k6-test.js
// Open-model: arrival rate = VUS*5 RPS (matches report's Table 5.2 targets). Mix: 70% read / 20% write / 10% admin.
import http from 'k6/http';
import { check } from 'k6';
import { Counter } from 'k6/metrics';

const BASE = __ENV.BASE_URL || 'http://localhost:3000';
const VUS = Number(__ENV.VUS || 50);
const TENANTS = Number(__ENV.TENANTS || 50);
const DURATION = __ENV.DURATION || '2m';
const rateLimited = new Counter('rate_limited_429');

export const options = {
  scenarios: {
    mix: { executor: 'constant-arrival-rate', rate: VUS * 5, timeUnit: '1s', duration: DURATION, preAllocatedVUs: VUS, maxVUs: VUS * 2 },
  },
  summaryTrendStats: ['med', 'p(95)', 'p(99)'],
  thresholds: { http_req_duration: ['p(95)<500'], http_req_failed: ['rate<0.01'] },
};

const J = { headers: { 'content-type': 'application/json' } };

export function setup() {
  const out = [];
  for (let i = 0; i < TENANTS; i++) {
    const email = `load-${Date.now()}-${i}@bench.io`;
    const r = http.post(`${BASE}/api/v1/auth/register`, JSON.stringify({ tenantName: `bench-${i}`, email, password: 'password123' }), J);
    if (r.status !== 201) throw new Error(`register ${r.status}: ${r.body}`);
    const token = r.json('accessToken');
    const auth = { headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` } };
    const ids = [];
    for (let d = 0; d < 5; d++) ids.push(http.post(`${BASE}/api/v1/documents`, JSON.stringify({ title: `seed-${d}` }), auth).json('id'));
    out.push({ token, ids });
  }
  return out;
}

export default function (tenants) {
  const t = tenants[Math.floor(Math.random() * tenants.length)];
  const auth = { headers: { 'content-type': 'application/json', authorization: `Bearer ${t.token}` } };
  const p = Math.random();
  let res;
  if (p < 0.7) res = Math.random() < 0.5 ? http.get(`${BASE}/api/v1/documents`, auth) : http.get(`${BASE}/api/v1/documents/${t.ids[Math.floor(Math.random() * t.ids.length)]}`, auth);
  else if (p < 0.9) res = http.post(`${BASE}/api/v1/documents`, JSON.stringify({ title: 'load', body: 'x'.repeat(200) }), auth);
  else res = http.get(`${BASE}/api/v1/users`, auth);
  if (res.status === 429) rateLimited.add(1);
  check(res, { ok: (r) => r.status === 200 || r.status === 201 });
}

export function handleSummary(data) {
  const m = data.metrics, d = m.http_req_duration.values;
  const row = { vus: VUS, target_rps: VUS * 5, actual_rps: +m.http_reqs.values.rate.toFixed(1), p50: +d.med.toFixed(1), p95: +d['p(95)'].toFixed(1), p99: +d['p(99)'].toFixed(1), error_pct: +(m.http_req_failed.values.rate * 100).toFixed(2), rate_limited: m.rate_limited_429 ? m.rate_limited_429.values.count : 0 };
  return { [`results/k6-${VUS}.json`]: JSON.stringify(row), stdout: JSON.stringify(row) + '\n' };
}
