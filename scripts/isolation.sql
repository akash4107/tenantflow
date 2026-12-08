-- Run as tenantflow_app. Covers T1, T2, T10 at DB level. Seeds fixtures; last statement is EXPECTED to error (cross-tenant write blocked).
\set ON_ERROR_STOP on
\c tenantflow tenantflow_admin
BEGIN;
INSERT INTO tenants(id,name) VALUES ('aaaaaaaa-0000-0000-0000-000000000001','A'),('bbbbbbbb-0000-0000-0000-000000000002','B');
INSERT INTO documents(id,tenant_id,title) VALUES
 ('aaaaaaaa-1111-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000001','A-doc'),
 ('bbbbbbbb-1111-0000-0000-000000000002','bbbbbbbb-0000-0000-0000-000000000002','B-doc');
COMMIT;
\c tenantflow tenantflow_app
\echo T1: no session var -> expect 0
SELECT count(*) AS t1_rows FROM documents;
BEGIN;
SELECT set_config('app.current_tenant_id','aaaaaaaa-0000-0000-0000-000000000001',true);
\echo T2: tenant A sees only A (1), and 0 for B doc
SELECT count(*) AS visible FROM documents;
SELECT count(*) AS b_doc FROM documents WHERE id='bbbbbbbb-1111-0000-0000-000000000002';
\echo write-check: inserting into tenant B must FAIL
SAVEPOINT s;
INSERT INTO documents(tenant_id,title) VALUES ('bbbbbbbb-0000-0000-0000-000000000002','evil');
