'use client';

import { useState } from 'react';

export default function BillingPortalButton() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function openPortal() {
    if (busy) return;
    setBusy(true); setError('');
    try {
      const response = await fetch('/api/billing/portal', { method: 'POST', cache: 'no-store' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Billing management is not available yet.');
      if (typeof data.url !== 'string' || !data.url.startsWith('https://')) throw new Error('The billing portal returned an invalid link.');
      window.location.assign(data.url);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not open billing management.'); }
    finally { setBusy(false); }
  }

  return <div className="billing-portal-action"><button type="button" onClick={() => void openPortal()} disabled={busy}>{busy ? 'Opening billing…' : 'Manage billing & invoices'}</button>{error && <small role="alert">{error}</small>}</div>;
}
