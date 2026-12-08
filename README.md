# TenantFlow (Phase 1: backend core)

Multi-tenant SaaS core: Postgres RLS, NestJS, Redis token-bucket, SQS audit pipeline, idempotent Stripe webhooks.

## Run locally
```bash
cp .env.example .env && export $(grep -v '^#' .env | xargs)
docker compose up -d
# create FIFO queue in LocalStack
docker compose exec localstack awslocal sqs create-queue --queue-name tenantflow-audit.fifo \
  --attributes FifoQueue=true,ContentBasedDeduplication=false
npm install && npm run build
npm run start &     # API  :3000
npm run worker &    # audit worker
npm run test:isolation   # DB-level RLS tests (T1, T2, write-check)
```

## Smoke test
```bash
curl -s -c jar -X POST localhost:3000/api/v1/auth/register -H 'content-type: application/json' \
  -d '{"tenantName":"Acme","email":"a@acme.com","password":"password123"}'
# use accessToken: POST/GET /api/v1/documents with  -H "authorization: Bearer <token>"
```

## Design notes (deviations from the report, all deliberate)
- `set_config('app.current_tenant_id', $1, true)` instead of string-interpolated `SET LOCAL` (the report's snippet is SQL-injectable).
- App connects as a non-superuser, non-owner role. Superusers bypass RLS even with FORCE; the report's claim otherwise is incorrect.
- Auth/webhook/audit-worker use a separate BYPASSRLS role since no tenant context exists there.
- Interceptor rolls back on handler errors too (report's version only caught setup errors) and fixes the `.handle().handle()` typo.
