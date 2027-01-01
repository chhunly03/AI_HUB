type ProviderName = 'gemini' | 'openai' | 'anthropic';
type Usage = { inputTokens: number; outputTokens: number };
type ProviderResult = { text: string; provider: ProviderName; model: string; usage: Usage; latencyMs: number; estimatedCostUsd: number | null };
type ProviderState = { requests: number; successes: number; failures: number; fallbacks: number; inputTokens: number; outputTokens: number; totalLatencyMs: number; lastFailureAt: string | null; lastError: string | null };
const state: Record<ProviderName, ProviderState> = {
  gemini: { requests: 0, successes: 0, failures: 0, fallbacks: 0, inputTokens: 0, outputTokens: 0, totalLatencyMs: 0, lastFailureAt: null, lastError: null },
  openai: { requests: 0, successes: 0, failures: 0, fallbacks: 0, inputTokens: 0, outputTokens: 0, totalLatencyMs: 0, lastFailureAt: null, lastError: null },
  anthropic: { requests: 0, successes: 0, failures: 0, fallbacks: 0, inputTokens: 0, outputTokens: 0, totalLatencyMs: 0, lastFailureAt: null, lastError: null }
};
const DEFAULT_TIMEOUT_MS = 20000;
const DEFAULT_RETRIES = 2;
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const numberEnv = (name: string, fallback: number) => {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value >= 0 ? value : fallback;
};
const configuredProviders = (order?: ProviderName[]): ProviderName[] => {
  const requested = order || (process.env.AI_PROVIDER_ORDER || 'gemini,openai,anthropic').split(',').map(v => v.trim().toLowerCase());
  return [...new Set(requested.filter((v): v is ProviderName => v === 'gemini' || v === 'openai' || v === 'anthropic'))]
    .filter(provider => provider === 'gemini' ? Boolean(process.env.GEMINI_API_KEY) : provider === 'openai' ? Boolean(process.env.OPENAI_API_KEY) : Boolean(process.env.ANTHROPIC_API_KEY));
};
const modelList = (provider: ProviderName): string[] => {
  if (provider === 'gemini') {
    const values = [process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite', ...(process.env.GEMINI_FALLBACK_MODELS || 'gemini-2.5-flash,gemini-2.0-flash').split(',')];
    return [...new Set(values.map(v => v.trim().replace(/^models\//, '')).filter(Boolean))];
  }
  if (provider === 'openai') return [(process.env.OPENAI_MODEL || 'gpt-4.1-mini').trim()];
  return [(process.env.ANTHROPIC_MODEL || 'claude-haiku-4-5').trim()];
};
const retryable = (status: number, message: string) => {
  // Billing/quota exhaustion is not transient; retrying it wastes time before fallback.
  if (/no credits remaining|insufficient quota|quota exceeded|billing (?:hard )?limit|payment required|add credits|credit balance/i.test(message)) return false;
  return status === 429 || status === 503 || status === 500 || status === 502 || status === 504 ||
    /overload|high demand|temporarily unavailable|resource exhausted|capacity|rate.?limit/i.test(message);
};
const extractText = (provider: ProviderName, data: any): string => {
  if (provider === 'gemini') {
    if (typeof data?.output_text === 'string') return data.output_text.trim();
    return (data?.steps || []).filter((step: any) => step?.type === 'model_output')
      .flatMap((step: any) => step.content || []).filter((item: any) => item?.type === 'text')
      .map((item: any) => item.text).join('\n').trim();
  }
  if (provider === 'openai') {
    if (typeof data?.output_text === 'string') return data.output_text.trim();
    return (data?.output || []).flatMap((item: any) => item.content || [])
      .filter((item: any) => item.type === 'output_text' && typeof item.text === 'string')
      .map((item: any) => item.text).join('\n').trim();
  }
  return (data?.content || []).filter((item: any) => item.type === 'text' && typeof item.text === 'string')
    .map((item: any) => item.text).join('\n').trim();
};
const extractUsage = (provider: ProviderName, data: any): Usage => {
  const usage = data?.usage || {};
  return provider === 'anthropic'
    ? { inputTokens: Number(usage.input_tokens) || 0, outputTokens: Number(usage.output_tokens) || 0 }
    : { inputTokens: Number(usage.input_tokens ?? usage.prompt_tokens) || 0, outputTokens: Number(usage.output_tokens ?? usage.completion_tokens) || 0 };
};
const estimateCost = (provider: ProviderName, usage: Usage): number | null => {
  const prefix = provider.toUpperCase();
  const inputRate = process.env[`AI_COST_${prefix}_INPUT_PER_1M`];
  const outputRate = process.env[`AI_COST_${prefix}_OUTPUT_PER_1M`];
  if (inputRate === undefined || outputRate === undefined) return null;
  return (usage.inputTokens * numberEnv(`AI_COST_${prefix}_INPUT_PER_1M`, 0) +
    usage.outputTokens * numberEnv(`AI_COST_${prefix}_OUTPUT_PER_1M`, 0)) / 1_000_000;
};
async function requestProvider(provider: ProviderName, model: string, input: string, instructions: string, maxOutputTokens: number, timeoutMs: number) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    let url: string, headers: Record<string, string>, body: unknown;
    if (provider === 'gemini') {
      url = 'https://generativelanguage.googleapis.com/v1beta/interactions';
      headers = { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY! };
      body = { model, input, system_instruction: instructions, generation_config: { max_output_tokens: maxOutputTokens }, store: false };
    } else if (provider === 'openai') {
      url = 'https://api.openai.com/v1/responses';
      headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.OPENAI_API_KEY!}` };
      body = { model, input, instructions, max_output_tokens: maxOutputTokens, store: false };
    } else {
      url = 'https://api.anthropic.com/v1/messages';
      headers = { 'Content-Type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY!, 'anthropic-version': '2023-06-01' };
      body = { model, max_tokens: maxOutputTokens, system: instructions, messages: [{ role: 'user', content: input }] };
    }
    const response = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), cache: 'no-store', signal: controller.signal });
    const data = await response.json().catch(() => ({}));
    const message = data?.error?.message || data?.error?.type || data?.message || '';
    return { response, data, message: String(message) };
  } finally {
    clearTimeout(timer);
  }
}
export class AIProvidersUnavailableError extends Error {
  status = 503;
  constructor(message: string) { super(message); this.name = 'AIProvidersUnavailableError'; }
}
export async function generateWithFallback(input: string, instructions: string, maxOutputTokens = 2048, providerOrder?: ProviderName[]): Promise<ProviderResult> {
  const providers = configuredProviders(providerOrder);
  if (!providers.length) throw new AIProvidersUnavailableError('AI service is unavailable: no provider API keys are configured.');
  const timeoutMs = Math.min(60000, Math.max(1000, numberEnv('AI_PROVIDER_TIMEOUT_MS', DEFAULT_TIMEOUT_MS)));
  const retries = Math.min(4, Math.max(0, Math.floor(numberEnv('AI_PROVIDER_MAX_RETRIES', DEFAULT_RETRIES))));
  let lastMessage = 'All configured AI providers failed.';
  let previousProviderFailed = false;
  for (const provider of providers) {
    const models = modelList(provider);
    for (const model of models) {
      for (let attempt = 0; attempt <= retries; attempt++) {
        const started = Date.now();
        state[provider].requests++;
        try {
          const { response, data, message } = await requestProvider(provider, model, input, instructions, maxOutputTokens, timeoutMs);
          const latencyMs = Date.now() - started;
          state[provider].totalLatencyMs += latencyMs;
          if (!response.ok) {
            const errorText = message || `HTTP ${response.status}`;
            state[provider].failures++;
            state[provider].lastFailureAt = new Date().toISOString();
            state[provider].lastError = `HTTP ${response.status}: ${errorText.slice(0, 180)}`;
            console.error('[ai-provider] provider_failure', { provider, model, status: response.status, attempt: attempt + 1, latencyMs, message: errorText.slice(0, 180) });
            if (retryable(response.status, errorText) && attempt < retries) {
              const delayMs = Math.min(8000, numberEnv('AI_PROVIDER_BACKOFF_BASE_MS', 500) * (2 ** attempt)) + Math.floor(Math.random() * 200);
              await sleep(delayMs);
              continue;
            }
            lastMessage = errorText;
            break;
          }
          const text = extractText(provider, data);
          if (!text) { lastMessage = `${provider} returned an empty response.`; state[provider].failures++; break; }
          const usage = extractUsage(provider, data);
          state[provider].successes++;
          state[provider].inputTokens += usage.inputTokens;
          state[provider].outputTokens += usage.outputTokens;
          if (previousProviderFailed) state[provider].fallbacks++;
          console.info('[ai-provider] provider_success', { provider, model, latencyMs, inputTokens: usage.inputTokens, outputTokens: usage.outputTokens, estimatedCostUsd: estimateCost(provider, usage) });
          return { text, provider, model, usage, latencyMs, estimatedCostUsd: estimateCost(provider, usage) };
        } catch (error) {
          const latencyMs = Date.now() - started;
          state[provider].totalLatencyMs += latencyMs;
          const message = error instanceof Error ? error.message : 'Network error';
          state[provider].failures++;
          state[provider].lastFailureAt = new Date().toISOString();
          state[provider].lastError = message.slice(0, 180);
          console.error('[ai-provider] provider_exception', { provider, model, attempt: attempt + 1, latencyMs, message: message.slice(0, 180) });
          lastMessage = /abort|timeout/i.test(message) ? `${provider} timed out.` : message;
          if (attempt < retries) {
            const delayMs = Math.min(8000, numberEnv('AI_PROVIDER_BACKOFF_BASE_MS', 500) * (2 ** attempt)) + Math.floor(Math.random() * 200);
            await sleep(delayMs);
            continue;
          }
        }
      }
    }
    previousProviderFailed = true;
    console.warn('[ai-provider] fallback', { failedProvider: provider, nextProvider: providers[providers.indexOf(provider) + 1] || null, reason: lastMessage.slice(0, 180) });
  }
  throw new AIProvidersUnavailableError(`All configured AI providers are unavailable. No analysis was generated. Last provider error: ${lastMessage.slice(0, 220)}`);
}

export type AITask = 'trading_analysis' | 'code_generation' | 'structured_reasoning' | 'document_text';
export type TradingAIResult = { primary: ProviderResult; reviewer: ProviderResult | null; reviewStatus: 'agreed' | 'disagreed' | 'unavailable' | 'disabled' };

export function preferredProviderForTask(task: AITask): ProviderName {
  switch (task) {
    case 'document_text':
      return 'gemini';
    case 'trading_analysis':
    case 'code_generation':
    case 'structured_reasoning':
    default:
      return 'openai';
  }
}

export async function generateForTask(task: AITask, input: string, instructions: string, maxOutputTokens = 2048): Promise<ProviderResult> {
  const preferred = preferredProviderForTask(task);
  const configured = configuredProviders();
  const order: ProviderName[] = [preferred, ...configured.filter(provider => provider !== preferred)];
  return generateWithFallback(input, instructions, maxOutputTokens, order);
}

function extractTradingBias(text: string): 'long' | 'short' | 'wait' | null {
  const cleaned = text.replace(/\`\`\`(?:json)?/gi, '').replace(/\`\`\`/g, '').trim();
  try {
    const parsed = JSON.parse(cleaned);
    const bias = parsed?.setup?.bias ?? parsed?.bias;
    if (bias === 'long' || bias === 'short' || bias === 'wait') return bias;
  } catch { /* Reviewer may explain its conclusion in prose. */ }
  const match = cleaned.match(/(?:final\s+)?(?:bias|verdict|decision)\s*[:=]\s*(long|short|wait)/i);
  return match ? match[1].toLowerCase() as 'long' | 'short' | 'wait' : null;
}

export async function generateTradingAnalysis(input: string, instructions: string, maxOutputTokens = 2600): Promise<TradingAIResult> {
  const configured = configuredProviders();
  const primaryOrder: ProviderName[] = [
    ...(configured.includes('openai') ? ['openai' as const] : []),
    ...(configured.includes('gemini') ? ['gemini' as const] : []),
    ...(configured.includes('anthropic') ? ['anthropic' as const] : [])
  ];
  const primary = await generateWithFallback(input, instructions, maxOutputTokens, primaryOrder.length ? primaryOrder : undefined);
  if (process.env.AI_DUAL_REVIEW_ENABLED !== 'true') {
    return { primary, reviewer: null, reviewStatus: 'disabled' };
  }
  const reviewerAvailable = primary.provider === 'openai' && configured.includes('gemini');
  if (!reviewerAvailable) return { primary, reviewer: null, reviewStatus: 'unavailable' };

  const reviewInput = `Independently review the following trading analysis using ONLY the market evidence supplied in the original request. Do not assume the first model is correct. Recompute the directional conclusion from the supplied completed OHLCV candles and indicators. Never invent market facts. Return ONLY JSON: {"bias":"long|short|wait","agrees":true|false,"issues":["..."],"reason":"..."}.

Original analysis:
${primary.text}

Original market evidence and request:
${input}`;
  try {
    const reviewer = await generateWithFallback(reviewInput, 'You are an independent risk-focused trading analysis reviewer. Be conservative. If data is missing, contradictory, or insufficient, return wait. Do not provide fabricated prices or probabilities.', 900, ['gemini']);
    const primaryBias = extractTradingBias(primary.text);
    const reviewerBias = extractTradingBias(reviewer.text);
    const reviewStatus = primaryBias && reviewerBias ? (primaryBias === reviewerBias ? 'agreed' : 'disagreed') : 'unavailable';
    return { primary, reviewer, reviewStatus };
  } catch (error) {
    console.warn('[ai-provider] independent Gemini trading review unavailable; preserving primary result', error instanceof Error ? error.message : 'unknown error');
    return { primary, reviewer: null, reviewStatus: 'unavailable' };
  }
}

export async function generateGeminiContentWithFallback(contents: unknown, maxOutputTokens = 4096, preferredModel?: string) {
  if (!process.env.GEMINI_API_KEY) throw new AIProvidersUnavailableError('Gemini is not configured for this document format.');
  const models = [...new Set([
    preferredModel || process.env.GEMINI_DOCUMENT_MODEL || process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
    ...(process.env.GEMINI_FALLBACK_MODELS || 'gemini-2.5-flash,gemini-2.0-flash').split(',')
  ].map(model => model.trim().replace(/^models\//, '')).filter(Boolean))];
  const retries = Math.min(4, Math.max(0, Math.floor(numberEnv('AI_PROVIDER_MAX_RETRIES', DEFAULT_RETRIES))));
  const timeoutMs = Math.min(60000, Math.max(1000, numberEnv('AI_PROVIDER_TIMEOUT_MS', 30000)));
  let lastMessage = 'Gemini document models are unavailable.';
  for (const model of models) {
    for (let attempt = 0; attempt <= retries; attempt++) {
      const started = Date.now();
      state.gemini.requests++;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY! },
          body: JSON.stringify({ contents, generationConfig: { maxOutputTokens } }),
          cache: 'no-store',
          signal: controller.signal
        });
        const data = await response.json().catch(() => ({}));
        const latencyMs = Date.now() - started;
        state.gemini.totalLatencyMs += latencyMs;
        const message = String(data?.error?.message || '');
        if (!response.ok) {
          state.gemini.failures++;
          state.gemini.lastFailureAt = new Date().toISOString();
          state.gemini.lastError = `HTTP ${response.status}: ${message.slice(0, 160)}`;
          console.error('[ai-provider] gemini_document_failure', { model, status: response.status, attempt: attempt + 1, latencyMs, message: message.slice(0, 160) });
          lastMessage = message || `Gemini returned HTTP ${response.status}`;
          if (retryable(response.status, message) && attempt < retries) {
            await sleep(Math.min(8000, numberEnv('AI_PROVIDER_BACKOFF_BASE_MS', 500) * (2 ** attempt)) + Math.floor(Math.random() * 200));
            continue;
          }
          break;
        }
        const text = (data?.candidates?.[0]?.content?.parts || []).map((part: any) => part?.text || '').join('\\n').trim();
        if (!text) { lastMessage = 'Gemini returned no document text.'; state.gemini.failures++; break; }
        const usage = { inputTokens: Number(data?.usageMetadata?.promptTokenCount) || 0, outputTokens: Number(data?.usageMetadata?.candidatesTokenCount) || 0 };
        state.gemini.successes++;
        state.gemini.inputTokens += usage.inputTokens;
        state.gemini.outputTokens += usage.outputTokens;
        console.info('[ai-provider] gemini_document_success', { model, latencyMs, inputTokens: usage.inputTokens, outputTokens: usage.outputTokens, estimatedCostUsd: estimateCost('gemini', usage) });
        return { text, data, model, latencyMs, usage, estimatedCostUsd: estimateCost('gemini', usage) };
      } catch (error) {
        const latencyMs = Date.now() - started;
        state.gemini.totalLatencyMs += latencyMs;
        state.gemini.failures++;
        state.gemini.lastFailureAt = new Date().toISOString();
        lastMessage = error instanceof Error ? error.message : 'Gemini document request failed.';
        state.gemini.lastError = lastMessage.slice(0, 160);
        console.error('[ai-provider] gemini_document_exception', { model, attempt: attempt + 1, latencyMs, message: lastMessage.slice(0, 160) });
        if (attempt < retries) {
          await sleep(Math.min(8000, numberEnv('AI_PROVIDER_BACKOFF_BASE_MS', 500) * (2 ** attempt)) + Math.floor(Math.random() * 200));
          continue;
        }
      } finally {
        clearTimeout(timer);
      }
    }
    console.warn('[ai-provider] gemini_document_model_fallback', { failedModel: model, nextModel: models[models.indexOf(model) + 1] || null });
  }
  throw new AIProvidersUnavailableError(`Document analysis is unavailable. No analysis was generated. Last Gemini error: ${lastMessage.slice(0, 200)}`);
}

export function getAIProviderHealth() {
  const configured = configuredProviders();
  return {
    configuredProviders: configured,
    providers: Object.fromEntries((['gemini', 'openai', 'anthropic'] as ProviderName[]).map(provider => {
      const item = state[provider];
      return [provider, { configured: configured.includes(provider), ...item, averageLatencyMs: item.requests ? Math.round(item.totalLatencyMs / item.requests) : null }];
    })),
    policy: { timeoutMs: Math.min(60000, Math.max(1000, numberEnv('AI_PROVIDER_TIMEOUT_MS', DEFAULT_TIMEOUT_MS))), maxRetries: Math.min(4, Math.max(0, Math.floor(numberEnv('AI_PROVIDER_MAX_RETRIES', DEFAULT_RETRIES)))), backoff: 'exponential with jitter' }
  };
}

let healthCache: { checkedAtMs: number; value: ReturnType<typeof getAIProviderHealth> & { checkedAt: string; liveChecks: Record<string, unknown> } } | null = null;
export async function checkAIProviderHealth() {
  if (healthCache && Date.now() - healthCache.checkedAtMs < 30000) return healthCache.value;
  const providers = configuredProviders();
  const timeoutMs = Math.min(10000, Math.max(1000, numberEnv('AI_PROVIDER_HEALTH_TIMEOUT_MS', 5000)));
  const checks = await Promise.all((['gemini', 'openai', 'anthropic'] as ProviderName[]).map(async provider => {
    if (!providers.includes(provider)) return [provider, { configured: false, reachable: false, status: 'not_configured', latencyMs: null }] as const;
    const started = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      let url: string, headers: Record<string, string>;
      if (provider === 'gemini') {
        url = 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1';
        headers = { 'x-goog-api-key': process.env.GEMINI_API_KEY! };
      } else if (provider === 'openai') {
        url = 'https://api.openai.com/v1/models';
        headers = { Authorization: `Bearer ${process.env.OPENAI_API_KEY!}` };
      } else {
        url = 'https://api.anthropic.com/v1/models?limit=1';
        headers = { 'x-api-key': process.env.ANTHROPIC_API_KEY!, 'anthropic-version': '2023-06-01' };
      }
      const response = await fetch(url, { method: 'GET', headers, cache: 'no-store', signal: controller.signal });
      const latencyMs = Date.now() - started;
      const reachable = response.ok;
      if (!reachable) {
        const item = state[provider];
        item.lastFailureAt = new Date().toISOString();
        item.lastError = `Health probe HTTP ${response.status}`;
      }
      return [provider, { configured: true, reachable, status: reachable ? 'healthy' : response.status === 429 || response.status >= 500 ? 'degraded' : 'authentication_or_configuration_error', httpStatus: response.status, latencyMs }] as const;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Health probe failed';
      return [provider, { configured: true, reachable: false, status: /abort|timeout/i.test(message) ? 'timeout' : 'unreachable', latencyMs: Date.now() - started }] as const;
    } finally {
      clearTimeout(timer);
    }
  }));
  const value = { ...getAIProviderHealth(), checkedAt: new Date().toISOString(), liveChecks: Object.fromEntries(checks) };
  healthCache = { checkedAtMs: Date.now(), value };
  return value;
}
