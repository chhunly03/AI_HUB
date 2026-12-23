import Link from 'next/link';
import ThemeToggle from '@/components/theme-toggle';

const categories = [
  { name: 'Writing', items: [
    { title: 'Blog article', tool: 'write', description: 'Create a helpful, SEO-friendly article.', prompt: 'Write a clear, engaging blog article about [topic] for [target audience]. Include a compelling title, introduction, useful sections and a concise conclusion.' },
    { title: 'Professional email', tool: 'email', description: 'Write a polished email for work.', prompt: 'Write a professional, friendly email to [recipient] about [subject]. The purpose is [goal]. Keep it clear, concise and courteous.' },
    { title: 'Improve my writing', tool: 'write', description: 'Make a draft clearer and more natural.', prompt: 'Rewrite the following text to make it clearer, more engaging and professional while preserving its meaning and facts: [paste text]' },
    { title: 'Resume summary', tool: 'write', description: 'Create a strong professional profile.', prompt: 'Write a concise resume summary for a [role] with experience in [skills/industry]. Highlight measurable achievements and keep the tone confident.' }
  ]},
  { name: 'Business', items: [
    { title: 'Business plan outline', tool: 'write', description: 'Turn an idea into a practical plan.', prompt: 'Create a practical business plan outline for [business idea] serving [target customers] in [market]. Include value proposition, marketing, operations, risks and first steps.' },
    { title: 'Marketing campaign', tool: 'social', description: 'Plan a campaign with clear calls to action.', prompt: 'Create a marketing campaign for [product/service] targeting [audience]. Include the campaign idea, key message, channels, sample copy and calls to action.' },
    { title: 'Brand name ideas', tool: 'ideas', description: 'Explore memorable brand directions.', prompt: 'Suggest 20 memorable brand names for [business/product]. Explain the meaning and positioning of the strongest five.' }
  ]},
  { name: 'Learning', items: [
    { title: 'Explain a topic', tool: 'chat', description: 'Understand a difficult idea step by step.', prompt: 'Explain [topic] to a beginner using plain language, a simple analogy, a practical example and a short recap.' },
    { title: 'Study guide', tool: 'write', description: 'Create structured revision notes.', prompt: 'Create a study guide for [subject/topic]. Organize it into key concepts, definitions, examples, common mistakes and five review questions.' },
    { title: 'Summarize text', tool: 'summarize', description: 'Extract key ideas from long material.', prompt: 'Summarize the following text into its main points, important details and practical takeaways: [paste text]' }
  ]},
  { name: 'Development', items: [
    { title: 'Debug my code', tool: 'code', description: 'Find the cause and suggest a safe fix.', prompt: 'Review this code in [language/framework]. Explain the root cause of any bugs, edge cases and security concerns, then provide a corrected version and a short explanation: [paste code]' },
    { title: 'Explain code', tool: 'code', description: 'Understand unfamiliar code step by step.', prompt: 'Explain this code to me step by step. Describe its inputs, outputs, important functions, dependencies and possible edge cases: [paste code]' },
    { title: 'Design an API', tool: 'code', description: 'Plan a clean REST API.', prompt: 'Design a REST API for [feature] using [technology]. Include endpoints, request and response examples, validation, error handling, authentication considerations and database entities.' }
  ]},
  { name: 'Productivity', items: [
    { title: 'Improve grammar', tool: 'grammar', description: 'Polish writing while preserving meaning.', prompt: 'Correct grammar, spelling and clarity while preserving my original meaning and tone. Return the polished text first: [paste text]' },
    { title: 'Learn a topic', tool: 'study', description: 'Get a beginner-friendly lesson and quiz.', prompt: 'Teach me [topic] step by step as a beginner. Include a simple explanation, practical example, common mistakes and five quiz questions with an answer key.' },
    { title: '30-day business launch', tool: 'business', description: 'Turn an idea into a validation plan.', prompt: 'Create a 30-day launch and validation plan for [business idea] targeting [customers] in [market]. Include weekly milestones, low-cost experiments, marketing channels, costs to investigate and success measures.' }
  ]},
  { name: 'Social media', items: [
    { title: 'Weekly content plan', tool: 'social', description: 'Plan a week of useful social posts.', prompt: 'Create a seven-day social media content plan for [brand] targeting [audience]. Include a post idea, caption, format and call to action for each day.' },
    { title: 'Product description', tool: 'write', description: 'Describe a product with customer benefits.', prompt: 'Write a persuasive but accurate product description for [product], aimed at [audience]. Highlight benefits, key features and a clear call to action. Do not invent specifications.' }
  ]}
];

export const metadata = { title: 'Prompt Library | SparkTools AI', description: 'Ready-to-use prompt templates for writing, business, learning and social media.' };

export default function PromptLibraryPage() {
  return <main className="feature-page">
    <nav className="nav wrap feature-nav"><Link className="brand" href="/">✦ sparktools<span>.ai</span></Link><div className="feature-nav-actions"><Link href="/dashboard">Workspace</Link><Link href="/chat">AI chat</Link><ThemeToggle /></div></nav>
    <header className="feature-hero wrap"><p className="eyebrow">PROMPT LIBRARY</p><h1>Start with a better <span>prompt.</span></h1><p>Choose a ready-made template, personalize the details and open it directly in the AI studio.</p><Link className="dashboard-create" href="/#tools">Explore all tools ↗</Link></header>
    <div className="template-wrap wrap">{categories.map(category => <section className="template-category" key={category.name}><div className="dashboard-section-head"><h2>{category.name}</h2><span>{category.items.length} templates</span></div><div className="template-grid">{category.items.map(item => <article className="template-card" key={item.title}><span className="template-icon">✧</span><h3>{item.title}</h3><p>{item.description}</p><Link href={`/?tool=${item.tool}&template=${encodeURIComponent(item.prompt)}#tools`}>Use template <span aria-hidden="true">↗</span></Link></article>)}</div></section>)}</div>
    <footer className="wrap footer"><span>✦ sparktools.ai</span><span><Link href="/">AI studio</Link> · <Link href="/pricing">Plans</Link></span></footer>
  </main>;
}
