'use client';

import Link from 'next/link';

export default function AccountPage() {
  return (
    <main className="auth-page">
      <nav className="nav wrap auth-nav">
        <Link className="brand" href="/">✦ sparktools<span>.ai</span></Link>
        <Link className="nav-link" href="/">Back to tools</Link>
      </nav>
      <section className="auth-layout">
        <div className="auth-heading">
          <span className="auth-logo">✦</span>
          <p className="eyebrow">SIMPLE, ACCOUNT-FREE AI TOOLS</p>
          <h1>Just create. No sign-in needed.</h1>
          <p className="muted">Use SparkTools AI without creating an account or dealing with sign-in attempts.</p>
        </div>
        <div className="auth-card">
          <div className="auth-card-head">
            <p className="eyebrow">WELCOME TO SPARKTOOLS</p>
            <h2>No account required</h2>
            <p className="muted">Your AI tools are ready to use. Go back to the homepage, choose a tool, and generate your response.</p>
          </div>
          <Link className="auth-submit" href="/">Explore AI tools</Link>
        </div>
      </section>
    </main>
  );
}
