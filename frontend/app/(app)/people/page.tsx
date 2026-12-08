'use client';
import { FormEvent, useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';

export default function People() {
  const { can, role } = useAuth(); const router = useRouter();
  const [users, setUsers] = useState<{ id: string; email: string; role: string }[] | null>(null);
  const [f, setF] = useState({ email: '', password: '', role: 'member' }); const [err, setErr] = useState(''); const [ok, setOk] = useState('');
  useEffect(() => { if (!can('admin')) router.replace('/documents'); }, [can, router]);
  const load = useCallback(() => api('/api/v1/users').then(setUsers).catch((e) => setErr(e.message)), []);
  useEffect(() => { load(); }, [load]);

  async function invite(e: FormEvent) {
    e.preventDefault(); setErr(''); setOk('');
    try { await api('/api/v1/users', { method: 'POST', body: f }); setOk(`${f.email} can now sign in as ${f.role}.`); setF({ email: '', password: '', role: 'member' }); load(); }
    catch (x: any) { setErr(x.message); }
  }
  return (
    <>
      <header className="head"><h1>People</h1></header>
      <form className="row" onSubmit={invite}>
        <input required type="email" placeholder="Email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
        <input required minLength={8} type="password" placeholder="Temporary password (8+ characters)" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
        <select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })} aria-label="Role">
          <option value="viewer">Viewer</option><option value="member">Member</option>{role === 'owner' && <option value="admin">Admin</option>}
        </select>
        <button className="btn">Add person</button>
      </form>
      {err && <p className="err" role="alert">{err}</p>}{ok && <p className="ok" role="status">{ok}</p>}
      {users === null ? <p className="muted">Loading people…</p> : (
        <table><thead><tr><th>Email</th><th>Role</th></tr></thead><tbody>{users.map((u) => <tr key={u.id}><td>{u.email}</td><td>{u.role}</td></tr>)}</tbody></table>
      )}
    </>
  );
}
