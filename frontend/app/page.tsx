'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth';
export default function Home() {
  const { status } = useAuth(); const r = useRouter();
  useEffect(() => { if (status !== 'loading') r.replace(status === 'in' ? '/documents' : '/login'); }, [status, r]);
  return <p className="boot">Loading…</p>;
}
