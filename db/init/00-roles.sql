-- app role: RLS ALWAYS applies (not superuser, no BYPASSRLS, not table owner)
CREATE ROLE tenantflow_app LOGIN PASSWORD 'app_pw' NOSUPERUSER NOBYPASSRLS;
-- admin role: auth lookups, webhooks, audit worker (no tenant context available)
CREATE ROLE tenantflow_admin LOGIN PASSWORD 'admin_pw' NOSUPERUSER BYPASSRLS;
