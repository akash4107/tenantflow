'use client';
import { useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';

export default function Billing() {
  const { can, workspace, reloadWorkspace } = useAuth(); const router = useRouter(); const sp = useSearchParams();
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  useEffect(() => { if (!can('owner')) router.replace('/documents'); }, [can, router]);
  // Stripe webhooks update the plan asynchronously; re-read once after returning from checkout.
  useEffect(() => { if (sp.get('status') === 'success') { const t = setTimeout(reloadWorkspace, 3000); return () => clearTimeout(t); } }, [sp, reloadWorkspace]);

  async function upgrade() {
    setBusy(true); setErr('');
    try { window.location.href = (await api<{ url: string }>('/api/v1/billing/checkout', { method: 'POST' })).url; }
    catch (e: any) { setErr(e.message); setBusy(false); }
  }
  const active = workspace?.subscription_status === 'active' || workspace?.subscription_status === 'trialing';
  return (
    <>
      <header className="head"><h1>Billing</h1></header>
      {sp.get('status') === 'success' && <p className="ok" role="status">Payment received. Your plan updates as soon as Stripe confirms it.</p>}
      {sp.get('status') === 'cancelled' && <p className="muted">Checkout cancelled. Nothing was charged.</p>}
      <dl className="facts"><dt>Plan</dt><dd>{workspace?.plan}</dd><dt>Subscription</dt><dd>{workspace?.subscription_status}</dd></dl>
      {err && <p className="err" role="alert">{err}</p>}
      {!active && <button className="btn" onClick={upgrade} disabled={busy}>{busy ? 'Opening checkout…' : 'Upgrade to Pro'}</button>}
    </>
  );
}
