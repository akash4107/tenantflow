'use client';
import { FormEvent, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth';

export default function Login() {
  const { status, login, register } = useAuth(); const r = useRouter();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [f, setF] = useState({ name: '', email: '', password: '' });
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  useEffect(() => { if (status === 'in') r.replace('/documents'); }, [status, r]);

  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setErr('');
    try { mode === 'login' ? await login(f.email, f.password) : await register(f.name, f.email, f.password); }
    catch (x: any) { setErr(x.message); } finally { setBusy(false); }
  }
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  return (
    <main className="auth">
      <section className="auth-pitch">
        <h1>Every customer gets a workspace nobody else can open.</h1>
        <p>Rows are filtered by the database itself, not by application code, so a missed filter cannot leak data between workspaces.</p>
      </section>
      <form className="auth-form" onSubmit={submit}>
        <h2>{mode === 'login' ? 'Sign in' : 'Create your workspace'}</h2>
        {mode === 'register' && <label>Workspace name<input required value={f.name} onChange={set('name')} autoComplete="organization" /></label>}
        <label>Email<input required type="email" value={f.email} onChange={set('email')} autoComplete="email" /></label>
        <label>Password<input required type="password" minLength={8} value={f.password} onChange={set('password')} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} /></label>
        {err && <p className="err" role="alert">{err}</p>}
        <button className="btn" disabled={busy}>{busy ? 'Working…' : mode === 'login' ? 'Sign in' : 'Create workspace'}</button>
        <button type="button" className="link" onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setErr(''); }}>
          {mode === 'login' ? 'New here? Create a workspace' : 'Already have a workspace? Sign in'}
        </button>
      </form>
    </main>
  );
}
