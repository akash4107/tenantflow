import { QueueClient } from '@vercel/queue';
import { Pool } from 'pg';
import { AuditEvent } from '../../src/audit/audit.types';

const queue = new QueueClient();
const pool = new Pool({
  connectionString: process.env.ADMIN_DATABASE_URL,
  max: Number(process.env.ADMIN_PG_POOL_MAX) || 1,
});

export default queue.handleNodeCallback(async (event: AuditEvent) => {
  await pool.query(
    `INSERT INTO audit_logs(id,tenant_id,user_id,action,resource,ip,payload)
     VALUES ($1,$2,$3,$4,$5,$6,$7)
     ON CONFLICT (id) DO NOTHING`,
    [event.id, event.tenantId, event.userId, event.action, event.resource, event.ip, JSON.stringify(event.payload)],
  );
});
