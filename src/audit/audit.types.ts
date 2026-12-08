export interface AuditEvent {
  id: string;
  tenantId: string;
  userId: string;
  action: string;
  resource: string;
  ip: string;
  payload: unknown;
  ts: string;
}
