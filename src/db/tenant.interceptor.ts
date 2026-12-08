import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { from, lastValueFrom, Observable } from 'rxjs';
import { DbService } from './db.service';

/** Wraps every authenticated request in a tenant-bound transaction. Commit on success, rollback on any error. */
@Injectable()
export class TenantTransactionInterceptor implements NestInterceptor {
  constructor(private readonly db: DbService) {}
  intercept(ctx: ExecutionContext, next: CallHandler): Observable<any> {
    const user = ctx.switchToHttp().getRequest().user;
    if (!user?.tenantId) return next.handle(); // public routes
    return from(this.db.tenantTx(user.tenantId, () => lastValueFrom(next.handle(), { defaultValue: undefined })));
  }
}
