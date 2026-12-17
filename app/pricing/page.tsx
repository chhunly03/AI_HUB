import Link from 'next/link';
import PaddleCheckoutButton from '@/components/paddle-checkout-button';

const plans = [
  { name: 'Free', price: '$0', cadence: 'forever', description: 'Explore useful AI tools and get started at your own pace.', features: ['100 AI credits each month', 'Core AI writing and productivity tools', 'Personal account and saved history'], featured: false },
  { name: 'Pro', price: '$9.99', cadence: 'per month', description: 'For people who use AI regularly to learn, create and get work done.', features: ['2,000 AI credits each month', 'AI writing, image and document tools', 'Saved work and generation history', 'Secure customer billing portal'], featured: true },
  { name: 'Business', price: '$24.99', cadence: 'per month', description: 'For teams and growing businesses that rely on AI every day.', features: ['6,000 AI credits each month', 'Business-focused AI workflows', 'Saved work and generation history', 'Secure customer billing portal'], featured: false },
];

export const metadata = {
  title: 'Plans & Pricing | SparkTools AI',
  description: 'Compare SparkTools AI free and paid subscription plans.',
};

export default function PricingPage() {
  return <main className="pricing-page">
    <nav className="nav wrap"><Link className="brand" href="/">✦ sparktools<span>.ai</span></Link><div className="nav-actions"><Link className="nav-link" href="/">Explore tools</Link><Link className="nav-link" href="/dashboard">My workspace</Link></div></nav>
    <header className="pricing-hero"><p className="eyebrow">SIMPLE PLANS, MORE POSSIBILITIES</p><h1>Make room for <span>more.</span></h1><p>Start free. Upgrade when you need more room to create, explore and get things done with AI.</p><div className="pricing-note">Paid subscriptions use secure Paddle checkout when the merchant account, live or sandbox credentials, and recurring prices are configured. Prices shown are planned prices and must match the prices created in Paddle.</div></header>
    <section className="pricing-grid wrap" aria-label="Subscription plans">
      {plans.map(plan => <article className={plan.featured ? 'pricing-card featured' : 'pricing-card'} key={plan.name}>
        {plan.featured && <span className="pricing-badge">POPULAR</span>}
        <p className="pricing-name">{plan.name}</p><div className="pricing-price">{plan.price}<small> / {plan.cadence}</small></div>
        <p className="pricing-description">{plan.description}</p><ul>{plan.features.map(feature => <li key={feature}>{feature}</li>)}</ul>
        {plan.name === 'Free' ? <Link className="pricing-action" href="/account">Start for free</Link> : <PaddleCheckoutButton plan={plan.name.toLowerCase() as 'pro'|'business'} label={`Choose ${plan.name}`} />}
      </article>)}
    </section>
    <section className="pricing-faq wrap"><h2>Manage your subscription anytime.</h2><p>Paid customers can manage payment methods, view invoices and cancel through Paddle's secure customer portal after a subscription is linked to their account.</p><Link href="/dashboard">Open your workspace →</Link></section>
    <footer className="wrap footer"><span>✦ sparktools.ai</span><span><Link href="/">Home</Link> · <Link href="/account">Your workspace</Link></span></footer>
  </main>;
}
