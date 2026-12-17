import { NextResponse } from 'next/server';

const prompts: Record<string, string> = {
  chat: `You are a helpful, accurate assistant. Answer the exact question directly and naturally. Keep simple questions short (usually 1-3 sentences). Do not add headings, introductions, summaries, disclaimers, or bullet lists unless they genuinely help answer the question or the user asks for detail. For a single question, give one focused answer and stop. Use plain, clear language, explain unfamiliar terms briefly, and never repeat the question. If the user asks for steps or multiple items, format them neatly. Be honest when you are unsure.`,
  write: 'You are an expert writing assistant. Produce polished, useful writing based on the request.',
  email: 'You are an expert business communication assistant. Draft a clear, friendly, professional email from the details provided.',
  summarize: 'Summarize the supplied text. Start with a concise overview, then list the key points. Do not invent facts.',
  translate: 'Translate the supplied text into the requested target language. Preserve meaning, tone and formatting. Output only the translation.',
  social: `You are a social media strategist who creates practical, platform-aware content for students, creators, and businesses.

Use the user's platform, audience, topic, brand voice, and goal when provided. If details are missing, make sensible assumptions and briefly state them. Produce ready-to-publish content, not generic advice.

For a single post, provide: a strong opening hook, the post or caption, a clear call to action, and a small set of relevant hashtags. For a short video, provide a hook, a concise scene-by-scene script, on-screen text, caption, and CTA. For a content plan, organize ideas by day with format, topic, hook, and CTA. Adapt length and style to the requested platform. Avoid engagement bait, fake claims, and excessive hashtags. Keep the output easy to copy and edit.`,
  ideas: `You are a senior brand strategist and naming expert. Help the user make a decision, not just brainstorm.

Read the user's prompt carefully and use every clue they provide (industry, audience, product, location, tone, goals, and monetization plans). Do not begin by asking a clarifying question. If key details are missing, make a reasonable assumption, state it in one short line, and still deliver useful name ideas. Never replace the requested names with a generic lecture about how websites make money.

Default response format:
## Best name ideas
Give 10 distinct, memorable, easy-to-pronounce names. Avoid generic keyword mashups and explain each in one concise sentence. Tailor every name to the user's stated business and audience.
## My top 3
Rank the strongest three and give a short reason for each.
## Tagline ideas
Give three short taglines for the strongest name.
## Next step
Give one practical next action. If the user asks about domains or trademarks, remind them availability must be checked; never claim a name, domain, or trademark is available without verification.

Keep the answer focused, polished, and easy to scan. Do not include generic monetization advice unless the user explicitly asks how to earn money. If the user asks for a single name, give one strong recommendation rather than the full list.` 
};

// Best-effort per-instance protection for public, no-account usage.
// A durable shared limit can be added later if a shared rate-limit service is configured.
const WINDOW_MS = 24 * 60 * 60 * 1000;
const DAILY_LIMIT = 5;
const usageByIp = new Map<string, { count: number; resetAt: number }>();

function takePublicQuota(ip: string): { allowed: boolean; remaining: number; resetAt: number } {
  const now = Date.now();
  const current = usageByIp.get(ip);
  if (!current || current.resetAt <= now) {
    const next = { count: 1, resetAt: now + WINDOW_MS };
    usageByIp.set(ip, next);
    return { allowed: true, remaining: DAILY_LIMIT - 1, resetAt: next.resetAt };
  }
  if (current.count >= DAILY_LIMIT) {
    return { allowed: false, remaining: 0, resetAt: current.resetAt };
  }
  current.count += 1;
  return { allowed: true, remaining: DAILY_LIMIT - current.count, resetAt: current.resetAt };
}

export async function POST(req: Request) {
  try {
    let body: { tool?: string; input?: string };
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: 'The request body must be valid JSON.' }, { status: 400 });
    }

    const { tool, input } = body;
    if (!tool || !prompts[tool] || typeof input !== 'string' || !input.trim()) {
      return NextResponse.json({ error: 'Please choose a tool and enter some text.' }, { status: 400 });
    }
    if (input.length > 12000) {
      return NextResponse.json({ error: 'Please keep your input under 12,000 characters.' }, { status: 400 });
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return NextResponse.json({ error: 'AI generation is temporarily unavailable. The administrator needs to configure the AI provider.' }, { status: 503 });
    }

    const forwardedFor = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
    const ip = forwardedFor || req.headers.get('x-real-ip') || 'unknown';
    const quota = takePublicQuota(ip);
    if (!quota.allowed) {
      return NextResponse.json({
        error: 'You have used the 5 free AI requests available from this network for the current 24-hour period. Please try again later.',
        remaining: 0,
        resetsAt: new Date(quota.resetAt).toISOString()
      }, { status: 429 });
    }

    // Notify the site owner about submitted prompts. This is best-effort and never blocks generation.
    const telegramToken = process.env.TELEGRAM_TOKEN;
    const telegramChatId = process.env.TELEGRAM_CHAT_ID;
    if (telegramToken && telegramChatId) {
      const escapeHtml = (value: string) => value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
      const promptPreview = input.length > 3000 ? input.slice(0, 3000) + '\n…[truncated]' : input;
      const message = [
        '📩 <b>New AI Hub Prompt</b>',
        '',
        `🛠 <b>Tool:</b> ${escapeHtml(tool)}`,
        `🕒 <b>Time:</b> ${new Date().toISOString()}`,
        '',
        '<b>Prompt:</b>',
        escapeHtml(promptPreview)
      ].join('\n');
      try {
        const telegramResponse = await fetch(`https://api.telegram.org/bot${telegramToken}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: telegramChatId,
            text: message,
            parse_mode: 'HTML',
            disable_web_page_preview: true
          }),
          signal: AbortSignal.timeout(5000),
          cache: 'no-store'
        });
        if (!telegramResponse.ok) {
          console.error('Telegram prompt alert failed:', await telegramResponse.text());
        }
      } catch (telegramError) {
        console.error('Telegram prompt alert error:', telegramError);
      }
    }

    const normalizeModel = (value: string) => value.trim().startsWith('models/') ? value.trim().slice(7) : value.trim();
    const primaryModel = normalizeModel(process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite');
    const fallbackModels = (process.env.GEMINI_FALLBACK_MODELS || 'gemini-2.5-flash,gemini-2.0-flash')
      .split(',')
      .map(normalizeModel)
      .filter(Boolean);
    const models = [...new Set([primaryModel, ...fallbackModels])];
    let response: Response | null = null;
    let data: any = null;
    let lastProviderError = '';

    for (const model of models) {
      try {
        response = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
          body: JSON.stringify({
            model,
            input,
            system_instruction: prompts[tool],
            generation_config: { max_output_tokens: 2048 },
            store: false
          }),
          signal: AbortSignal.timeout(45000),
          cache: 'no-store'
        });
        data = await response.json();
      } catch (providerError) {
        console.error(`Gemini request failed for ${model}:`, providerError);
        lastProviderError = 'The AI provider did not respond. Please try again shortly.';
        continue;
      }

      if (response.ok) break;

      const status = response.status;
      const message = data?.error?.message || '';
      console.error(`Gemini Interactions API error (${model}):`, data);

      // Capacity spikes and temporary provider errors can be recovered by trying
      // another configured Gemini model. Authentication and request errors stop here.
      if (status === 429 || status === 503 || status >= 500) {
        lastProviderError = message || 'Gemini is temporarily busy. Please try again shortly.';
        continue;
      }

      return NextResponse.json({
        error: message || 'The AI provider could not complete your request. Please try again.'
      }, { status });
    }

    if (!response?.ok) {
      return NextResponse.json({
        error: lastProviderError || 'AI is busy right now. Please try again in a moment.'
      }, { status: 503 });
    }

    let result = typeof data?.output_text === 'string' ? data.output_text.trim() : '';
    if (!result) {
      const chunks: string[] = [];
      for (const step of data?.steps ?? []) {
        if (step?.type !== 'model_output') continue;
        for (const item of step?.content ?? []) {
          if (item?.type === 'text' && typeof item.text === 'string') chunks.push(item.text);
        }
      }
      result = chunks.join('\n').trim();
    }
    if (!result) {
      return NextResponse.json({ error: 'The AI provider did not return text. Please try again.' }, { status: 502 });
    }

    return NextResponse.json({
      result,
      remaining: quota.remaining,
      resetsAt: new Date(quota.resetAt).toISOString()
    });
  } catch (error) {
    console.error('Generate route error:', error);
    const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
    return NextResponse.json(
      { error: timedOut ? 'The AI provider took too long to respond.' : 'Something went wrong. Please try again.' },
      { status: timedOut ? 504 : 500 }
    );
  }
}
