import { Module } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { DbModule } from './db/db.module';
import { RedisModule } from './db/redis.module';
import { AuthModule } from './auth/auth.module';
import { JwtGuard } from './auth/jwt.guard';
import { RolesGuard } from './auth/roles.guard';
import { RateLimitGuard } from './rate-limit/rate-limit.guard';
import { TenantTransactionInterceptor } from './db/tenant.interceptor';
import { AuditInterceptor } from './audit/audit.interceptor';
import { DocumentsController } from './documents/documents.controller';
import { BillingController } from './billing/billing.controller';
import { UsersController } from './documents/users.controller';
import { WorkspaceController } from './billing/workspace.controller';

@Module({
  imports: [DbModule, RedisModule, AuthModule],
  controllers: [DocumentsController, UsersController, WorkspaceController, BillingController],
  providers: [
    // order matters: authenticate -> rate limit (needs tenant) -> authorize
    { provide: APP_GUARD, useClass: JwtGuard },
    { provide: APP_GUARD, useClass: RateLimitGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    // interceptors: audit (outer) -> tenant tx (inner), so audit fires only after commit succeeds
    { provide: APP_INTERCEPTOR, useClass: AuditInterceptor },
    { provide: APP_INTERCEPTOR, useClass: TenantTransactionInterceptor },
  ],
})
export class AppModule {}
