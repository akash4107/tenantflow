'use client';
import { FormEvent, useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';

interface Doc { id: string; title: string; version: number; created_at: string }

export default function Documents() {
  const { can } = useAuth();
  const [docs, setDocs] = useState<Doc[] | null>(null); const [q, setQ] = useState(''); const [title, setTitle] = useState('');
  const [editing, setEditing] = useState<string | null>(null); const [draft, setDraft] = useState(''); const [err, setErr] = useState('');

  const load = useCallback(() => api<Doc[]>(`/api/v1/documents${q ? `?q=${encodeURIComponent(q)}` : ''}`).then(setDocs).catch((e) => setErr(e.message)), [q]);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);
  const run = async (fn: () => Promise<any>) => { setErr(''); try { await fn(); await load(); } catch (e: any) { setErr(e.message); } };

  const add = (e: FormEvent) => { e.preventDefault(); run(async () => { await api('/api/v1/documents', { method: 'POST', body: { title } }); setTitle(''); }); };
  const rename = (id: string) => run(async () => { await api(`/api/v1/documents/${id}`, { method: 'PATCH', body: { title: draft } }); setEditing(null); });
  const del = (d: Doc) => confirm(`Delete “${d.title}”? This cannot be undone.`) && run(() => api(`/api/v1/documents/${d.id}`, { method: 'DELETE' }));

  return (
    <>
      <header className="head"><h1>Documents</h1><input className="search" placeholder="Search titles" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search documents" /></header>
      {can('member') && <form className="row" onSubmit={add}><input required placeholder="New document title" value={title} onChange={(e) => setTitle(e.target.value)} /><button className="btn">Add document</button></form>}
      {err && <p className="err" role="alert">{err}</p>}
      {docs === null ? <p className="muted">Loading documents…</p> : docs.length === 0 ? <p className="muted">{q ? 'No documents match that search.' : can('member') ? 'No documents yet. Add the first one above.' : 'No documents have been shared in this workspace yet.'}</p> : (
        <table><thead><tr><th>Title</th><th>Version</th><th>Created</th><th /></tr></thead>
          <tbody>{docs.map((d) => (
            <tr key={d.id}>
              <td>{editing === d.id ? <input autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && rename(d.id)} /> : d.title}</td>
              <td>{d.version}</td><td>{new Date(d.created_at).toLocaleDateString()}</td>
              <td className="acts">
                {can('member') && (editing === d.id ? <><button className="link" onClick={() => rename(d.id)}>Save</button><button className="link" onClick={() => setEditing(null)}>Cancel</button></> : <button className="link" onClick={() => { setEditing(d.id); setDraft(d.title); }}>Rename</button>)}
                {can('admin') && <button className="link danger" onClick={() => del(d)}>Delete</button>}
              </td>
            </tr>))}</tbody></table>
      )}
    </>
  );
}
