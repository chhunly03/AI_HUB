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

async function refundFreeRequest(supabaseUrl: string, serviceKey: string, userId: string): Promise<boolean> {
  try {
    const response = await fetch(supabaseUrl + '/rest/v1/rpc/refund_ai_request', {
      method: 'POST',
      headers: {
        apikey: serviceKey,
        Authorization: 'Bearer ' + serviceKey,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ p_user_id: userId }),
      cache: 'no-store'
    });
    if (!response.ok) console.error('AI request refund failed:', await response.text());
    return response.ok;
  } catch (error) {
    console.error('Could not refund unused AI request:', error);
    return false;
  }
}

export async function POST(req: Request) {
  let freeRequestConsumed = false;
  let quotaUserId = '';
  let quotaSupabaseUrl = '';
  let quotaServiceKey = '';

  try {
    const authHeader = req.headers.get('authorization') || '';
    const accessToken = authHeader.replace(/^Bearer\s+/i, '');
    const supabaseUrl = process.env.SUPABASE_URL;
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!accessToken) {
      return NextResponse.json({ error: 'Please sign in to use AI_HUB.' }, { status: 401 });
    }
    if (!supabaseUrl || !serviceKey || !anonKey) {
      return NextResponse.json({ error: 'AI_HUB account services are not configured yet.' }, { status: 503 });
    }
    const userResponse = await fetch(supabaseUrl + '/auth/v1/user', {
      headers: { apikey: anonKey, Authorization: 'Bearer ' + accessToken },
      cache: 'no-store'
    });
    if (!userResponse.ok) return NextResponse.json({ error: 'Your session expired. Please sign in again.' }, { status: 401 });
    const user = await userResponse.json();
    quotaUserId = user.id;
    quotaSupabaseUrl = supabaseUrl;
    quotaServiceKey = serviceKey;
    const adminHeaders = { apikey: serviceKey, Authorization: 'Bearer ' + serviceKey, 'Content-Type': 'application/json' };
    const subResponse = await fetch(supabaseUrl + '/rest/v1/subscriptions?user_id=eq.' + encodeURIComponent(user.id) + '&select=status,paid_until', { headers: adminHeaders });
    if (!subResponse.ok) return NextResponse.json({ error: 'Could not check your plan.' }, { status: 503 });
    const subscriptions = await subResponse.json();
    let premium = subscriptions[0]?.status === 'active' && subscriptions[0]?.paid_until && new Date(subscriptions[0].paid_until) > new Date();
    if (subscriptions[0]?.status === 'active' && !premium) {
      await fetch(supabaseUrl + '/rest/v1/subscriptions?user_id=eq.' + encodeURIComponent(user.id), {
        method: 'PATCH', headers: { ...adminHeaders, Prefer: 'return=minimal' },
        body: JSON.stringify({ status: 'expired', plan: 'free', updated_at: new Date().toISOString() })
      });
    }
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

    // Check provider configuration before reserving a free request.
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return NextResponse.json({ error: 'Gemini is not connected yet. Add GEMINI_API_KEY in Vercel.' }, { status: 503 });
    }

    if (!premium) {
      const usageResponse = await fetch(supabaseUrl + '/rest/v1/rpc/consume_ai_request', {
        method: 'POST', headers: adminHeaders, body: JSON.stringify({ p_user_id: user.id, p_limit: 5 })
      });
      if (!usageResponse.ok) return NextResponse.json({ error: 'Trial usage could not be checked. Please try again later.' }, { status: 503 });
      const usage = await usageResponse.json();
      const usageRow = Array.isArray(usage) ? usage[0] : usage;
      if (!usageRow?.allowed) return NextResponse.json({ error: 'You have used your 5 free AI requests for today. Subscribe for $2/month to unlock premium access.' }, { status: 429 });
      freeRequestConsumed = true;
    }
    const model = (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').replace(/^models\//, '');
    const response = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        model,
        input,
        system_instruction: prompts[tool],
        generation_config: { max_output_tokens: 2048 },
        store: false
      }),
      signal: AbortSignal.timeout(45000)
    });
    const data = await response.json();
    if (!response.ok) {
      console.error('Gemini Interactions API error:', data);
      let refundMessage = '';
      if (freeRequestConsumed) {
        const refunded = await refundFreeRequest(supabaseUrl, serviceKey, user.id);
        freeRequestConsumed = false;
        refundMessage = refunded ? ' Your free request was restored.' : ' We could not confirm the usage refund; please contact support if your daily count changed.';
      }
      return NextResponse.json({
        error: (data?.error?.message || 'Gemini request failed. Check API key, model access and quota.') + refundMessage
      }, { status: response.status });
    }
    const result = extractOutputText(data);
    if (!result) {
      let refundMessage = '';
      if (freeRequestConsumed) {
        const refunded = await refundFreeRequest(supabaseUrl, serviceKey, user.id);
        freeRequestConsumed = false;
        refundMessage = refunded ? ' Your free request was restored.' : ' We could not confirm the usage refund; please contact support if your daily count changed.';
      }
      return NextResponse.json({ error: 'Gemini did not return text.' + refundMessage + ' Please try again.' }, { status: 502 });
    }
    freeRequestConsumed = false;
    return NextResponse.json({ result, premium });
  } catch (error) {
    let refundMessage = '';
    if (freeRequestConsumed && quotaSupabaseUrl && quotaServiceKey && quotaUserId) {
      const refunded = await refundFreeRequest(quotaSupabaseUrl, quotaServiceKey, quotaUserId);
      freeRequestConsumed = false;
      refundMessage = refunded ? ' Your free request was restored.' : ' We could not confirm the usage refund; please contact support if your daily count changed.';
    }
    console.error('Generate route error:', error);
    const timedOut = error instanceof Error &&
      (error.name === 'TimeoutError' || error.name === 'AbortError');
    return NextResponse.json(
      { error: (timedOut ? 'The AI provider took too long to respond.' : 'Something went wrong.') + refundMessage + ' Please try again.' },
      { status: timedOut ? 504 : 500 }
    );
  }
}
