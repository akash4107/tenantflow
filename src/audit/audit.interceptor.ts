import { CallHandler, ExecutionContext, Injectable, Logger, NestInterceptor } from '@nestjs/common';
import { SQSClient, SendMessageCommand } from '@aws-sdk/client-sqs';
import { randomUUID } from 'crypto';
import { Observable, tap } from 'rxjs';

const sqs = new SQSClient({ region: process.env.AWS_REGION, endpoint: process.env.AWS_ENDPOINT_URL });

/** Fire-and-forget audit event for successful state-changing requests. Never blocks or fails the request. */
@Injectable()
export class AuditInterceptor implements NestInterceptor {
  private log = new Logger('Audit');
  intercept(ctx: ExecutionContext, next: CallHandler): Observable<any> {
    const req = ctx.switchToHttp().getRequest();
    if (req.method === 'GET' || !req.user || !process.env.AUDIT_QUEUE_URL) return next.handle();
    return next.handle().pipe(tap(() => {
      const id = randomUUID();
      const body = { id, tenantId: req.user.tenantId, userId: req.user.userId, action: req.method, resource: req.route?.path ?? req.path, ip: req.ip, payload: req.body ?? null, ts: new Date().toISOString() };
      sqs.send(new SendMessageCommand({
        QueueUrl: process.env.AUDIT_QUEUE_URL, MessageBody: JSON.stringify(body),
        MessageGroupId: body.tenantId, MessageDeduplicationId: id,
      })).catch((e) => this.log.error(`enqueue failed: ${e.message}`));
    }));
  }
}
