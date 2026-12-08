import { SetMetadata } from '@nestjs/common';
export type Role = 'owner' | 'admin' | 'member' | 'viewer';
export interface AuthUser { userId: string; tenantId: string; role: Role }
export const ROLE_RANK: Record<Role, number> = { viewer: 1, member: 2, admin: 3, owner: 4 };
export const IS_PUBLIC = 'isPublic';
export const Public = () => SetMetadata(IS_PUBLIC, true);
export const MIN_ROLE = 'minRole';
/** Minimum role required (owner > admin > member > viewer). */
export const MinRole = (r: Role) => SetMetadata(MIN_ROLE, r);
