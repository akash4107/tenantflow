'use client';
import { useEffect } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth';

export default function Shell({ children }: { children: React.ReactNode }) {
  const { status, workspace, role, can, logout } = useAuth(); const r = useRouter(); const path = usePathname();
  useEffect(() => { if (status === 'out') r.replace('/login'); }, [status, r]);
  if (status !== 'in') return <p className="boot">Loading…</p>;
  const nav = [{ href: '/documents', label: 'Documents', ok: true }, { href: '/people', label: 'People', ok: can('admin') }, { href: '/billing', label: 'Billing', ok: can('owner') }];
  return (
    <div className="shell">
      <aside className="rail">
        <div className="tenant"><strong>{workspace?.name}</strong><span className="chip">{role} · {workspace?.plan}</span></div>
        <nav>{nav.filter((n) => n.ok).map((n) => <Link key={n.href} href={n.href} className={path === n.href ? 'on' : ''}>{n.label}</Link>)}</nav>
        <button className="link" onClick={logout}>Sign out</button>
      </aside>
      <main className="main">{children}</main>
    </div>
  );
}
