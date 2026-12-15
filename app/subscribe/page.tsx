'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { createBrowserSupabase } from '../../lib/supabase-browser';

const khqrPayload = "00020101021129360009khqr@aclb01090857871790206ACLEDA392800042CCY01014051185517527931520459995802KH53031165913CHORN CHHUNLY6010Phnom Penh6304E36F";
const qrImage = `https://api.qrserver.com/v1/create-qr-code/?size=360x360&format=png&data=${encodeURIComponent(khqrPayload)}`;

export default function SubscribePage() {
  const [name, setName] = useState('');
  const [reference, setReference] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [status, setStatus] = useState('');
  const [paymentId, setPaymentId] = useState('');
  const [paymentStatus, setPaymentStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [sessionToken,setSessionToken]=useState('');
  const supabase=useMemo(()=>createBrowserSupabase(),[]);
  useEffect(()=>{supabase.auth.getSession().then(({data})=>setSessionToken(data.session?.access_token||''));const {data}=supabase.auth.onAuthStateChange((_e,s)=>setSessionToken(s?.access_token||''));return ()=>data.subscription.unsubscribe();},[supabase]);

  async function submitPayment(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file) { setStatus('Please attach your payment receipt screenshot.'); return; }
    setBusy(true);
    setStatus('');
    try {
      const data = new FormData();
      data.set('customer', name);
      data.set('transactionId', reference);
      data.set('receipt', file);
      if(!sessionToken) throw new Error('Please create an account or sign in on the homepage before submitting payment.');
      const response = await fetch('/api/payment/submit', { method: 'POST', headers:{Authorization:'Bearer '+sessionToken}, body: data });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not submit payment proof.');
      setPaymentId(result.paymentId || '');
      setPaymentStatus('pending');
      setStatus('Receipt sent for review. Your subscription is not active until the administrator checks your payment.');
      setName(''); setReference(''); setFile(null);
      const input = document.getElementById('receipt-file') as HTMLInputElement | null;
      if (input) input.value = '';
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Submission failed.');
    } finally { setBusy(false); }
  }

  return (
    <main className="wrap" style={{ maxWidth: 760, paddingTop: 48, paddingBottom: 80 }}>
      <Link href="/" style={{ color: 'inherit', textDecoration: 'none' }}>← Back to SparkTools AI</Link>
      <p className="eyebrow" style={{ marginTop: 36 }}>SPARKTOOLS AI MEMBERSHIP</p>
      <h1 style={{ fontSize: 'clamp(2.4rem, 7vw, 4rem)', marginBottom: 8 }}>Simple monthly access.</h1>
      <p className="lead">One plan. Clear pricing. Manual payment review. Create an account first to link your payment to your premium access.</p>
      <section className="editor" style={{ marginTop: 28 }}>
        <p className="eyebrow">MONTHLY PLAN</p>
        <p style={{ fontSize: '3rem', fontWeight: 750, margin: '8px 0' }}>$2<span style={{ fontSize: '1rem', fontWeight: 400 }}>/ month</span></p>
        <h2 style={{ fontSize: '1.3rem' }}>1. Scan to pay</h2>
        <img src={qrImage} alt="ACLEDA KHQR payment code" style={{ display: 'block', width: 'min(100%, 320px)', margin: '18px auto', borderRadius: 12, background: 'white', padding: 12 }} />
        <p className="muted">Use a KHQR-supported banking app. Check the amount and recipient before confirming your transfer.</p>
      </section>
      {paymentId && <section className="editor" style={{ marginTop: 24 }}><h2>Payment review status</h2><p>Reference: <code>{paymentId}</code></p><p>Status: <strong>{paymentStatus.toUpperCase()}</strong></p><button type="button" onClick={async()=>{const r=await fetch("/api/payment/status?id="+encodeURIComponent(paymentId),{headers:{Authorization:"Bearer "+sessionToken}});const d=await r.json();if(r.ok)setPaymentStatus(d.status);}}>Refresh status</button></section>}
      <section className="editor" style={{ marginTop: 24 }}>
        <h2 style={{ fontSize: '1.3rem' }}>2. Send your payment receipt</h2>
        <p className="muted">Attach a screenshot of the completed bank receipt. It will be sent to our administrator's Telegram group for manual checking.</p>
        <form onSubmit={submitPayment} style={{ display: 'grid', gap: 14, marginTop: 18 }}>
          <label style={{ display: 'grid', gap: 6 }}>Your name
            <input required maxLength={80} value={name} onChange={e=>setName(e.target.value)} placeholder="Name on your account" />
          </label>
          <label style={{ display: 'grid', gap: 6 }}>Bank transaction reference
            <input required maxLength={100} value={reference} onChange={e=>setReference(e.target.value)} placeholder="Transaction/reference number" />
          </label>
          <label style={{ display: 'grid', gap: 6 }}>Payment receipt image
            <input id="receipt-file" required type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>setFile(e.target.files?.[0] || null)} />
          </label>
          <button type="submit" disabled={busy}>{busy ? 'Sending receipt…' : 'Submit payment proof'}</button>
        </form>
        {status && <p role="status" aria-live="polite" style={{ marginTop: 16 }}>{status}</p>}
        <p className="muted" style={{ marginTop: 18 }}>Submitting a receipt does not itself confirm payment or activate your subscription. An administrator will compare the receipt with the actual bank transaction before approving or rejecting it.</p>
      </section>
    </main>
  );
}
