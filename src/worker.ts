import 'reflect-metadata';
import { SQSClient, ReceiveMessageCommand, DeleteMessageBatchCommand } from '@aws-sdk/client-sqs';
import { Pool } from 'pg';

const sqs = new SQSClient({ region: process.env.AWS_REGION, endpoint: process.env.AWS_ENDPOINT_URL });
const pool = new Pool({ connectionString: process.env.ADMIN_DATABASE_URL });
const url = process.env.AUDIT_QUEUE_URL!;
let running = true;
process.on('SIGTERM', () => (running = false));
process.on('SIGINT', () => (running = false));

async function main() {
  console.log('audit worker started');
  while (running) {
    try {
      const r = await sqs.send(new ReceiveMessageCommand({ QueueUrl: url, MaxNumberOfMessages: 10, WaitTimeSeconds: 20 }));
      const msgs = r.Messages ?? [];
      if (!msgs.length) continue;
      const evs = msgs.map((m) => JSON.parse(m.Body!));
      const cols = 7;
      const values = evs.map((_, i) => `($${i * cols + 1},$${i * cols + 2},$${i * cols + 3},$${i * cols + 4},$${i * cols + 5},$${i * cols + 6},$${i * cols + 7})`).join(',');
      const params = evs.flatMap((e) => [e.id, e.tenantId, e.userId, e.action, e.resource, e.ip, JSON.stringify(e.payload)]);
      // ON CONFLICT makes redelivery harmless; single bulk insert = one write per batch
      await pool.query(`INSERT INTO audit_logs(id,tenant_id,user_id,action,resource,ip,payload) VALUES ${values} ON CONFLICT (id) DO NOTHING`, params);
      await sqs.send(new DeleteMessageBatchCommand({ QueueUrl: url, Entries: msgs.map((m, i) => ({ Id: String(i), ReceiptHandle: m.ReceiptHandle! })) }));
    } catch (e: any) {
      console.error('worker error', e.message);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  await pool.end();
}
main();
