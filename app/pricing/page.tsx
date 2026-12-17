import Link from 'next/link';

const plans = [
  {
    name: 'Free',
    price: '$0',
    cadence: 'forever',
    description: 'Explore useful AI tools and get started at your own pace.',
    features: ['100 AI credits each month', 'Core AI writing and productivity tools', 'Personal account and saved history'],
    action: 'Start for free',
    href: '/account',
    featured: false,
  },
  {
    name: 'Pro',
    price: '$9.99',
    cadence: 'per month · proposed',
    description: 'For people who use AI regularly to learn, create and get work done.',
    features: ['2,000 AI credits each month', 'Expanded creative and document tools', 'More saved work and history', 'Faster support'],
    action: 'Pro plan coming soon',
    href: '/account',
    featured: true,
  },
  {
    name: 'Business',
    price: '$24.99',
    cadence: 'per month · proposed',
    description: 'For teams and growing businesses that rely on AI every day.',
    features: ['6,000 AI credits each month', 'Business-focused workflows', 'Team workspace features planned', 'Priority support'],
    action: 'Business plan coming soon',
    href: '/account',
    featured: false,
  },
];

export const metadata = {
  title: 'Plans & Pricing | SparkTools AI',
  description: 'Explore SparkTools AI free and upcoming paid plans for AI productivity.',
};

export default function PricingPage() {
  return (
    <main className="pricing-page">
      <nav className="nav wrap">
        <Link className="brand" href="/">✦ sparktools<span>.ai</span></Link>
        <div className="nav-actions">
          <Link className="nav-link" href="/">Explore tools</Link>
          <Link className="nav-link" href="/account">My workspace</Link>
        </div>
      </nav>
      <header className="pricing-hero">
        <p className="eyebrow">SIMPLE PLANS, MORE POSSIBILITIES</p>
        <h1>Make room for <span>more.</span></h1>
        <p>Start free. Upgrade when you need more room to create, explore and get things done with AI.</p>
        <div className="pricing-note">Credit allowances are configured in the application. Paid checkout is not connected; Pro and Business prices are planning examples, not active offers or billing.</div>
      </header>
      <section className="pricing-grid wrap" aria-label="Subscription plans">
        {plans.map((plan) => (
          <article className={plan.featured ? 'pricing-card featured' : 'pricing-card'} key={plan.name}>
            {plan.featured && <span className="pricing-badge">POPULAR</span>}
            <p className="pricing-name">{plan.name}</p>
            <div className="pricing-price">{plan.price}<small> / {plan.cadence}</small></div>
            <p className="pricing-description">{plan.description}</p>
            <ul>{plan.features.map((feature) => <li key={feature}>{feature}</li>)}</ul>
            <Link className={plan.featured ? 'pricing-action primary-action' : 'pricing-action'} href={plan.href}>{plan.action}</Link>
          </article>
        ))}
      </section>
      <section className="pricing-faq wrap">
        <h2>Built to grow with your work.</h2>
        <p>Every plan is designed around clear usage limits. Before paid plans launch, we'll publish exact allowances, supported payment methods, renewal and cancellation terms.</p>
        <Link href="/#tools">Explore the AI tools <span aria-hidden="true">→</span></Link>
      </section>
      <footer className="wrap footer"><span>✦ sparktools.ai</span><span><Link href="/">Home</Link> · <Link href="/account">Your workspace</Link></span></footer>
    </main>
  );
}
