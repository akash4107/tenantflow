# TenantFlow

Multi-tenant SaaS foundation with PostgreSQL Row-Level Security, a NestJS API, a Next.js interface, Redis-backed rate limiting and refresh-token rotation, asynchronous audit processing, and idempotent Stripe webhooks.

## Run locally

Requirements: Node.js 22+, npm, and Docker Compose.

```bash
cp .env.example .env
docker compose up -d
docker compose exec localstack awslocal sqs create-queue \
  --queue-name tenantflow-audit.fifo \
  --attributes FifoQueue=true,ContentBasedDeduplication=false
npm install
npm run build
```

In separate terminals:

```bash
# API
set -a; source .env; set +a
npm run start:dev
```

```bash
# Local SQS audit worker
set -a; source .env; set +a
npm run worker:dev
```

```bash
# Web interface
cd frontend
npm install
npm run dev
```

Open http://localhost:3001. Run the E2E suite with the API, Docker services, queue, and worker running:

```bash
cd ..
set -a; source .env; set +a
npm run test:e2e
npm run test:isolation
```

### API smoke test

```bash
curl -s -c jar -X POST localhost:3000/api/v1/auth/register \
  -H 'content-type: application/json' \
  -d '{"tenantName":"Acme","email":"a@acme.com","password":"password123"}'
# Use the returned accessToken to call /api/v1/documents with an Authorization: Bearer header.
```

## Deploy the full app on Vercel

The Vercel setup uses two projects connected to this GitHub repository:

1. **API project:** repository root `.`. Vercel detects the NestJS entrypoint in `src/main.ts` and deploys it as a Function.
2. **Frontend project:** repository root `frontend/`. Vercel detects the Next.js app. Set `API_URL` to the API project's HTTPS URL; Next.js proxies `/api/*` so the refresh cookie remains same-origin in the browser.

Use the `initial-import` branch as the production branch for both projects. The `main` branch still has an AWS deployment workflow.

### External services

- **PostgreSQL:** Create a PostgreSQL 16 project on Neon. Create a `tenantflow_admin` role using the Neon Console or API so it receives the `neon_superuser` membership required to bypass RLS. Use its connection string for `ADMIN_DATABASE_URL`.
- **App database role:** Set a strong `APP_DB_PASSWORD`, then run the migration once. It creates the restricted `tenantflow_app` role and applies the schema/RLS policies. Afterward, use the `tenantflow_app` connection string for `DATABASE_URL`. Prefer Neon's pooled connection string for the API, with SSL enabled.
- **Redis:** Create an Upstash Redis database and set `REDIS_URL` to its TLS (`rediss://`) connection string.
- **Audit queue:** Production defaults to Vercel Queues. The API publishes events to `tenantflow-audit`; a private queue-triggered Function inserts them into `audit_logs`. Delivery is at least once, so the insert remains idempotent. Local development continues to use LocalStack SQS.
- **Stripe:** Billing checkout/webhooks need `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, and `STRIPE_PRICE_ID`. Set `APP_ORIGIN` to the frontend's HTTPS URL.

### Configure Vercel

Create the API and frontend projects in Vercel from the same GitHub repository. Set the API project's Node.js runtime to 22 and add these environment variables to the API project:

```text
DATABASE_URL
ADMIN_DATABASE_URL
APP_DB_PASSWORD
JWT_SECRET
REDIS_URL
PG_POOL_MAX=2
ADMIN_PG_POOL_MAX=1
AUDIT_QUEUE_PROVIDER=vercel
STRIPE_SECRET_KEY                 # optional until billing is configured
STRIPE_WEBHOOK_SECRET             # optional until billing is configured
STRIPE_PRICE_ID                   # optional until billing is configured
APP_ORIGIN                        # frontend HTTPS URL
```

Set `API_URL` in the frontend project to the deployed API origin, for example `https://tenantflow-api.vercel.app`. Add secrets through Vercel project settings; never commit them to GitHub.

After linking the API project locally and pulling its environment variables, build and run the database migration once:

```bash
vercel link
vercel env pull .env.local
set -a; source .env.local; set +a
npm run build
npm run migrate
```

The Vercel Queue SDK uses the deployment's Vercel OIDC credentials automatically. For local queue testing, link the API project and run `vercel env pull` before using `vercel dev`. The existing Docker/LocalStack workflow does not require Vercel credentials.

Vercel Hobby is intended for personal, non-commercial projects and has monthly usage limits. Neon, Upstash, and Vercel Queues also have quotas; usage can be paused or limited when a free quota is reached. Review each provider's current limits before launch.

## Tests

```bash
npm run test:e2e
npm run test:isolation
```

The E2E scenarios cover tenant isolation/IDOR, RBAC, token rotation and replay, rate limiting, audit delivery, Stripe webhook idempotency, pooled-connection hygiene, injection handling, and concurrent updates.

## Design notes

- Tenant data requests run in a transaction with parameterized `set_config('app.current_tenant_id', $1, true)`. PostgreSQL RLS is the shared row-isolation boundary.
- The app role is a non-superuser, non-owner role with `NOBYPASSRLS`; privileged auth, migration, and audit operations use a separate admin connection.
- Access JWTs expire after 15 minutes; refresh tokens rotate and reuse revokes the token family.
- The audit interceptor records successful state-changing requests asynchronously; queue failures are logged without failing the API response. Queue delivery can be retried; database inserts are idempotent by event ID.
- The rate limiter fails open if Redis is unavailable; this trades abuse protection for API availability and should be reconsidered for production.
