import { NextResponse } from 'next/server';

const prompts: Record<string, string> = {
  chat: 'You are a helpful, accurate assistant. Answer clearly and practically.',
  write: 'You are an expert writing assistant. Produce polished, useful writing based on the request.',
  email: 'You are an expert business communication assistant. Draft a clear, friendly, professional email from the details provided.',
  summarize: 'Summarize the supplied text. Start with a concise overview, then list the key points. Do not invent facts.',
  translate: 'Translate the supplied text into the requested target language. Preserve meaning, tone and formatting. Output only the translation.',
  ideas: 'Generate creative, memorable business or product name ideas. Briefly explain each name and avoid claiming availability of domains or trademarks.'
};

function extractOutputText(data: any): string {
  if (typeof data?.output_text === 'string') return data.output_text.trim();
  const chunks: string[] = [];
  for (const step of data?.steps ?? []) {
    if (step?.type !== 'model_output') continue;
    for (const item of step?.content ?? []) {
      if (item?.type === 'text' && typeof item.text === 'string') chunks.push(item.text);
    }
  }
  return chunks.join('\n').trim();
}

export async function POST(req: Request) {
  try {
    const { tool, input } = await req.json();
    if (!tool || !prompts[tool] || typeof input !== 'string' || !input.trim()) {
      return NextResponse.json({ error: 'Please choose a tool and enter some text.' }, { status: 400 });
    }
    if (input.length > 12000) {
      return NextResponse.json({ error: 'Please keep your input under 12,000 characters.' }, { status: 400 });
    }
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return NextResponse.json({ error: 'Gemini is not connected yet. Add GEMINI_API_KEY to .env.local or your Vercel environment variables.' }, { status: 503 });
    }
    const model = (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').replace(/^models\//, '');
    const response = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({ model, input, system_instruction: prompts[tool], store: false })
    });
    const data = await response.json();
    if (!response.ok) {
      console.error('Gemini Interactions API error:', data);
      return NextResponse.json({ error: data?.error?.message || 'Gemini request failed. Check your API key, model access and quota.' }, { status: response.status });
    }
    const result = extractOutputText(data);
    return NextResponse.json({ result: result || 'No response was generated.' });
  } catch (error) {
    console.error('Generate route error:', error);
    return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 500 });
  }
}
