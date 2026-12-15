'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { createBrowserSupabase } from '../../../lib/supabase-browser';

type Payment = {
  id: string;
  user_id: string;
  customer_name: string;
  transaction_reference: string;
  amount: number;
  currency: string;
  status: 'pending' | 'approved' | 'rejected';
  created_at: string;
  reviewed_at: string | null;
  receiptUrl: string | null;
};

export default function AdminPayments() {
  const supabase = useMemo(() => createBrowserSupabase(), []);
  const [token, setToken] = useState('');
  const [items, setItems] = useState<Payment[]>([]);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setToken(data.session?.access_token || ''));
  }, [supabase]);

  const load = useCallback(async () => {
    if (!token) return;
    const response = await fetch('/api/admin/payments', {
      headers: { Authorization: 'Bearer ' + token },
      cache: 'no-store'
    });
    const data = await response.json();
    if (!response.ok) {
      setError(data.error || 'Could not load payment reviews.');
      return;
    }
    setItems(data.payments || []);
    setError('');
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  async function decide(paymentId: string, action: 'approve' | 'reject') {
    setBusy(paymentId);
    setMessage('');
    setError('');
    try {
      const response = await fetch('/api/admin/payments', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + token
        },
        body: JSON.stringify({ paymentId, action })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not update the payment.');
      setMessage(action === 'approve'
        ? 'Approved. Premium access is active for 30 days.'
        : 'Rejected. Customer remains on the free plan.');
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not update the payment.');
    } finally {
      setBusy('');
    }
  }

  return (
    <main className="wrap" style={{ maxWidth: 960, paddingTop: 48, paddingBottom: 80 }}>
      <Link href="/">← AI_HUB</Link>
      <p className="eyebrow" style={{ marginTop: 30 }}>ADMIN CONSOLE</p>
      <h1>Payment reviews</h1>
      <p className="muted">Open the receipt, then verify the transaction in your bank app before approving.</p>
      <button className="secondary" onClick={load} disabled={!token}>Refresh</button>
      {message && <p role="status">{message}</p>}
      {error && <p role="alert" className="error">{error}</p>}

      <div style={{ display: 'grid', gap: 14, marginTop: 24 }}>
        {items.map(payment => (
          <section className="editor" key={payment.id}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
              <b>{payment.customer_name}</b>
              <span className="plan-pill">{payment.status.toUpperCase()}</span>
            </div>
            <p>{payment.amount} {payment.currency} · {payment.transaction_reference}</p>
            <small>Customer account: {payment.user_id}</small>
            {payment.receiptUrl ? (
              <a href={payment.receiptUrl} target="_blank" rel="noreferrer" style={{ display: 'block', marginTop: 14 }}>
                <img
                  src={payment.receiptUrl}
                  alt={'Payment receipt from ' + payment.customer_name}
                  loading="lazy"
                  style={{ display: 'block', maxWidth: '100%', maxHeight: 360, objectFit: 'contain', border: '1px solid var(--line)', borderRadius: 10 }}
                />
                <small>Open full receipt image ↗</small>
              </a>
            ) : (
              <p className="muted">Receipt preview unavailable. Check the receipt in the Telegram review message.</p>
            )}
            {payment.status === 'pending' && (
              <div className="account-actions" style={{ marginTop: 16 }}>
                <button className="primary-button" disabled={busy === payment.id || Boolean(busy)} onClick={() => decide(payment.id, 'approve')}>
                  {busy === payment.id ? 'Saving…' : 'Approve & activate Premium'}
                </button>
                <button className="secondary" disabled={busy === payment.id || Boolean(busy)} onClick={() => decide(payment.id, 'reject')}>
                  Reject & keep free plan
                </button>
              </div>
            )}
          </section>
        ))}
        {token && !items.length && !error && <p className="muted">No payment submissions.</p>}
      </div>
    </main>
  );
}
