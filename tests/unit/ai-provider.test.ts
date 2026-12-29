import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateWithFallback, AIProvidersUnavailableError, checkAIProviderHealth } from '../../lib/ai-provider.ts';

const envKeys = [
  'AI_PROVIDER_ORDER','AI_PROVIDER_TIMEOUT_MS','AI_PROVIDER_MAX_RETRIES','AI_PROVIDER_BACKOFF_BASE_MS',
  'GEMINI_API_KEY','GEMINI_MODEL','GEMINI_FALLBACK_MODELS','OPENAI_API_KEY','OPENAI_MODEL',
  'ANTHROPIC_API_KEY','ANTHROPIC_MODEL','AI_COST_GEMINI_INPUT_PER_1M','AI_COST_GEMINI_OUTPUT_PER_1M'
];
let savedEnv: Record<string, string | undefined> = {};
let originalFetch: typeof fetch;

const jsonResponse = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
const geminiResponse = (text: string) => jsonResponse({ output_text: text, usage: { input_tokens: 11, output_tokens: 7 } });

beforeEach(() => {
  savedEnv = Object.fromEntries(envKeys.map(key => [key, process.env[key]]));
  originalFetch = globalThis.fetch;
  for (const key of envKeys) delete process.env[key];
  process.env.AI_PROVIDER_ORDER = 'gemini,openai,anthropic';
  process.env.AI_PROVIDER_MAX_RETRIES = '1';
  process.env.AI_PROVIDER_BACKOFF_BASE_MS = '0';
  process.env.GEMINI_API_KEY = 'test-gemini-key';
  process.env.GEMINI_MODEL = 'gemini-test-model';
  process.env.GEMINI_FALLBACK_MODELS = 'gemini-test-model';
});
afterEach(() => {
  for (const key of envKeys) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key]!;
  }
  globalThis.fetch = originalFetch;
});

describe('AI provider fallback', () => {
  it('retries Gemini after 429 and returns usage and configured cost estimate', async () => {
    let calls = 0;
    process.env.AI_COST_GEMINI_INPUT_PER_1M = '1';
    process.env.AI_COST_GEMINI_OUTPUT_PER_1M = '2';
    globalThis.fetch = (async () => {
      calls++;
      return calls === 1 ? jsonResponse({ error: { message: 'rate limit' } }, 429) : geminiResponse('verified response');
    }) as typeof fetch;
    const result = await generateWithFallback('prompt', 'system');
    assert.equal(calls, 2);
    assert.equal(result.text, 'verified response');
    assert.equal(result.provider, 'gemini');
    assert.deepEqual(result.usage, { inputTokens: 11, outputTokens: 7 });
    assert.equal(result.estimatedCostUsd, (11 + 14) / 1_000_000);
  });

  it('falls back to OpenAI after Gemini remains overloaded', async () => {
    let geminiCalls = 0;
    process.env.OPENAI_API_KEY = 'test-openai-key';
    globalThis.fetch = (async (url: string | URL | Request) => {
      if (String(url).includes('generativelanguage.googleapis.com')) {
        geminiCalls++;
        return jsonResponse({ error: { message: 'high demand overload' } }, 503);
      }
      return jsonResponse({ output_text: 'openai fallback response', usage: { input_tokens: 5, output_tokens: 8 } });
    }) as typeof fetch;
    const result = await generateWithFallback('prompt', 'system');
    assert.equal(geminiCalls, 2);
    assert.equal(result.provider, 'openai');
    assert.equal(result.text, 'openai fallback response');
  });

  it('falls through to Anthropic when Gemini and OpenAI are unavailable', async () => {
    process.env.OPENAI_API_KEY = 'test-openai-key';
    process.env.ANTHROPIC_API_KEY = 'test-anthropic-key';
    process.env.AI_PROVIDER_MAX_RETRIES = '0';
    globalThis.fetch = (async (url: string | URL | Request) => {
      const target = String(url);
      if (target.includes('generativelanguage.googleapis.com')) return jsonResponse({ error: { message: 'overloaded' } }, 503);
      if (target.includes('api.openai.com')) return jsonResponse({ error: { message: 'busy' } }, 503);
      return jsonResponse({ content: [{ type: 'text', text: 'anthropic recovery' }], usage: { input_tokens: 4, output_tokens: 6 } });
    }) as typeof fetch;
    const result = await generateWithFallback('prompt', 'system');
    assert.equal(result.provider, 'anthropic');
    assert.equal(result.text, 'anthropic recovery');
  });

  it('falls back after a provider timeout', async () => {
    process.env.OPENAI_API_KEY = 'test-openai-key';
    let calls = 0;
    globalThis.fetch = (async (url: string | URL | Request) => {
      calls++;
      if (String(url).includes('generativelanguage.googleapis.com')) {
        const error = new Error('request timed out');
        error.name = 'TimeoutError';
        throw error;
      }
      return jsonResponse({ output_text: 'recovered', usage: {} });
    }) as typeof fetch;
    const result = await generateWithFallback('prompt', 'system');
    assert.equal(result.provider, 'openai');
    assert.equal(result.text, 'recovered');
    assert.equal(calls, 3);
  });

  it('fails explicitly when every configured provider fails', async () => {
    process.env.AI_PROVIDER_MAX_RETRIES = '0';
    globalThis.fetch = (async () => jsonResponse({ error: { message: 'provider unavailable' } }, 503)) as typeof fetch;
    await assert.rejects(
      generateWithFallback('market prompt', 'trading rules'),
      (error: unknown) => error instanceof AIProvidersUnavailableError && /No analysis was generated/.test(error.message)
    );
  });

  it('reports live provider health without returning credentials', async () => {
    globalThis.fetch = (async () => jsonResponse({ data: [] })) as typeof fetch;
    const health = await checkAIProviderHealth();
    assert.equal(health.liveChecks.gemini.reachable, true);
    assert.equal(health.liveChecks.openai.configured, false);
    assert.equal(JSON.stringify(health).includes('test-gemini-key'), false);
  });
});
