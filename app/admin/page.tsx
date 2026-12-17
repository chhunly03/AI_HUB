'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import ThemeToggle from '@/components/theme-toggle';

export default function AdminPage() {
  const [data, setData] = useState<{ users: number; generations: number } | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    fetch('/api/admin/overview', { cache: 'no-store' }).then(async response => {
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not load admin analytics.');
      setData(result);
    }).catch(reason => setError(reason instanceof Error ? reason.message : 'Could not load admin analytics.')).finally(() => setLoading(false));
  }, []);
  return <main className="feature-page"><nav className="nav wrap feature-nav"><Link className="brand" href="/">✦ sparktools<span>.ai</span></Link><div className="feature-nav-actions"><Link href="/dashboard">Workspace</Link><ThemeToggle/></div></nav><div className="admin-wrap"><p className="eyebrow">ADMINISTRATION</p><h1>Platform overview</h1><p className="muted">Private operational metrics for authorized administrators.</p>{loading ? <p className="admin-state">Loading platform metrics…</p> : error ? <p className="dashboard-error" role="alert">{error}</p> : <div className="dashboard-stats"><article className="dashboard-stat"><span>Registered accounts</span><strong>{data?.users ?? 0}</strong><small>Total accounts created</small></article><article className="dashboard-stat"><span>AI generations</span><strong>{data?.generations ?? 0}</strong><small>Total saved generations</small></article></div>}<p className="admin-note">Admin access is controlled on the server by the ADMIN_EMAILS environment variable. Never rely on hiding this page in the browser for security.</p></div></main>;
}
