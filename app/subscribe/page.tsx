import Link from 'next/link';

const monthlyPrice = '$2';

export const metadata = {
  title: 'Subscribe — SparkTools AI',
  description: 'SparkTools AI monthly subscription and QR payment instructions.',
};

export default function SubscribePage() {
  const khqrPayload = "00020101021129360009khqr@aclb01090857871790206ACLEDA392800042CCY01014051185517527931520459995802KH53031165913CHORN CHHUNLY6010Phnom Penh6304E36F";
  const qrImage = `https://api.qrserver.com/v1/create-qr-code/?size=360x360&format=png&data=${encodeURIComponent(khqrPayload)}`;

  return (
    <main className="wrap" style={{ maxWidth: 760, paddingTop: 48, paddingBottom: 80 }}>
      <Link href="/" style={{ color: 'inherit', textDecoration: 'none' }}>← Back to SparkTools AI</Link>
      <p className="eyebrow" style={{ marginTop: 36 }}>SPARKTOOLS AI MEMBERSHIP</p>
      <h1 style={{ fontSize: 'clamp(2.4rem, 7vw, 4rem)', marginBottom: 8 }}>Simple monthly access.</h1>
      <p className="lead">One plan. Clear pricing. No automatic renewal is enabled in this QR setup.</p>

      <section className="editor" style={{ marginTop: 28 }}>
        <p className="eyebrow">MONTHLY PLAN</p>
        <p style={{ fontSize: '3rem', fontWeight: 750, margin: '8px 0' }}>{monthlyPrice}<span style={{ fontSize: '1rem', fontWeight: 400 }}>/ month</span></p>
        <p className="muted">Initial subscription price for SparkTools AI.</p>
        <hr style={{ opacity: 0.2, margin: '24px 0' }} />
        <h2 style={{ fontSize: '1.3rem' }}>Pay using QR</h2>
        {qrImage ? (
          // Configure this URL only with the merchant's genuine payment QR image.
          <img src={qrImage} alt="SparkTools AI payment QR code" style={{ display: 'block', width: 'min(100%, 320px)', margin: '18px auto', borderRadius: 12, background: 'white', padding: 12 }} />
        ) : (
          <div role="status" style={{ padding: 28, margin: '18px 0', border: '1px dashed currentColor', borderRadius: 12, textAlign: 'center' }}>
            <strong>Payment QR not configured yet</strong>
            <p className="muted">The merchant QR image will appear here after it is added to the deployment settings.</p>
          </div>
        )}
        <ol style={{ lineHeight: 1.8, paddingLeft: 22 }}>
          <li>Scan the official merchant QR using your banking app.</li>
          <li>Pay the displayed monthly amount of USD 2.</li>
          <li>Keep your transaction receipt and reference number.</li>
          <li>Wait for the site administrator to verify the payment and activate access.</li>
        </ol>
        <p className="muted" style={{ marginTop: 18 }}>Important: QR payments are not automatically verified in this initial version. Paying does not activate a subscription until an administrator confirms the transaction. Automatic recurring billing, payment callbacks and account entitlements require an approved merchant account and backend configuration.</p>
      </section>
      <p className="muted" style={{ marginTop: 24, fontSize: '.9rem' }}>Questions? Return to the <Link href="/">main website</Link>.</p>
    </main>
  );
}
