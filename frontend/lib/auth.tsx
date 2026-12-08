'use client';
import { createContext, useCallback, useContext, useEffect, useState, ReactNode } from 'react';
import { api, refresh, setToken } from './api';

export type Role = 'owner' | 'admin' | 'member' | 'viewer';
export const RANK: Record<Role, number> = { viewer: 1, member: 2, admin: 3, owner: 4 };
interface Workspace { id: string; name: string; plan: string; subscription_status: string }
interface Ctx { status: 'loading' | 'out' | 'in'; role: Role; workspace: Workspace | null; can: (min: Role) => boolean;
  login: (e: string, p: string) => Promise<void>; register: (n: string, e: string, p: string) => Promise<void>; logout: () => Promise<void>; reloadWorkspace: () => Promise<void> }
const C = createContext<Ctx>(null as any);
export const useAuth = () => useContext(C);

const roleOf = (t: string): Role => JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).role;

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Ctx['status']>('loading');
  const [role, setRole] = useState<Role>('viewer');
  const [workspace, setWorkspace] = useState<Workspace | null>(null);

  const reloadWorkspace = useCallback(async () => setWorkspace(await api('/api/v1/workspace')), []);
  const enter = useCallback(async (t: string) => { setToken(t); setRole(roleOf(t)); await reloadWorkspace(); setStatus('in'); }, [reloadWorkspace]);

  useEffect(() => { refresh().then((t) => (t ? enter(t) : setStatus('out'))).catch(() => setStatus('out')); }, [enter]);

  const login = async (email: string, password: string) => enter((await api('/api/v1/auth/login', { method: 'POST', body: { email, password } })).accessToken);
  const register = async (tenantName: string, email: string, password: string) => enter((await api('/api/v1/auth/register', { method: 'POST', body: { tenantName, email, password } })).accessToken);
  const logout = async () => { await api('/api/v1/auth/logout', { method: 'POST' }).catch(() => {}); setToken(null); setWorkspace(null); setStatus('out'); };
  const can = (min: Role) => RANK[role] >= RANK[min];

  return <C.Provider value={{ status, role, workspace, can, login, register, logout, reloadWorkspace }}>{children}</C.Provider>;
}
