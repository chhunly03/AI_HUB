import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateWithFallback, generateForTask, generateTradingAnalysis, preferredProviderForTask, AIProvidersUnavailableError, checkAIProviderHealth } from '../../lib/ai-provider.ts';

const envKeys = [
  'AI_PROVIDER_ORDER','AI_PROVIDER_TIMEOUT_MS','AI_PROVIDER_MAX_RETRIES','AI_PROVIDER_BACKOFF_BASE_MS',
  'GEMINI_API_KEY','GEMINI_MODEL','GEMINI_FALLBACK_MODELS','OPENAI_API_KEY','OPENAI_MODEL',
  'ANTHROPIC_API_KEY','ANTHROPIC_MODEL','AI_DUAL_REVIEW_ENABLED','AI_COST_GEMINI_INPUT_PER_1M','AI_COST_GEMINI_OUTPUT_PER_1M'
];
let savedEnv = {};
let originalFetch;
const jsonResponse = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
const geminiResponse = text => jsonResponse({ output_text: text, usage: { input_tokens: 11, output_tokens: 7 } });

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
    else process.env[key] = savedEnv[key];
  }
  globalThis.fetch = originalFetch;
});

describe('AI provider fallback', () => {
  it('retries Gemini after 429 and returns usage and configured cost estimate', async () => {
    let calls = 0;
    process.env.AI_COST_GEMINI_INPUT_PER_1M = '1';
    process.env.AI_COST_GEMINI_OUTPUT_PER_1M = '2';
    globalThis.fetch = async () => {
      calls++;
      return calls === 1 ? jsonResponse({ error: { message: 'rate limit' } }, 429) : geminiResponse('verified response');
    };
    const result = await generateWithFallback('prompt', 'system');
    assert.equal(calls, 2);
    assert.equal(result.text, 'verified response');
    assert.equal(result.provider, 'gemini');
    assert.deepEqual(result.usage, { inputTokens: 11, outputTokens: 7 });
    assert.equal(result.estimatedCostUsd, (11 + 14) / 1_000_000);
  });

  it('does not retry OpenAI when the account has no credits and immediately falls back', async () => {
    process.env.OPENAI_API_KEY = 'test-openai-key';
    let openAiCalls = 0;
    globalThis.fetch = async url => {
      if (String(url).includes('api.openai.com')) {
        openAiCalls++;
        return jsonResponse({ error: { message: 'You have no credits remaining. Add credits to continue.' } }, 429);
      }
      return geminiResponse('Gemini fallback after billing error');
    };
    const result = await generateForTask('code_generation', 'prompt', 'system');
    assert.equal(openAiCalls, 1);
    assert.equal(result.provider, 'gemini');
    assert.equal(result.text, 'Gemini fallback after billing error');
  });

  it('falls back to OpenAI after Gemini remains overloaded', async () => {
    let geminiCalls = 0;
    process.env.OPENAI_API_KEY = 'test-openai-key';
    globalThis.fetch = async url => {
      if (String(url).includes('generativelanguage.googleapis.com')) {
        geminiCalls++;
        return jsonResponse({ error: { message: 'high demand overload' } }, 503);
      }
      return jsonResponse({ output_text: 'openai fallback response', usage: { input_tokens: 5, output_tokens: 8 } });
    };
    const result = await generateWithFallback('prompt', 'system');
    assert.equal(geminiCalls, 2);
    assert.equal(result.provider, 'openai');
    assert.equal(result.text, 'openai fallback response');
  });

  it('falls through to Anthropic when Gemini and OpenAI are unavailable', async () => {
    process.env.OPENAI_API_KEY = 'test-openai-key';
    process.env.ANTHROPIC_API_KEY = 'test-anthropic-key';
    process.env.AI_PROVIDER_MAX_RETRIES = '0';
    globalThis.fetch = async url => {
      const target = String(url);
      if (target.includes('generativelanguage.googleapis.com')) return jsonResponse({ error: { message: 'overloaded' } }, 503);
      if (target.includes('api.openai.com')) return jsonResponse({ error: { message: 'busy' } }, 503);
      return jsonResponse({ content: [{ type: 'text', text: 'anthropic recovery' }], usage: { input_tokens: 4, output_tokens: 6 } });
    };
    const result = await generateWithFallback('prompt', 'system');
    assert.equal(result.provider, 'anthropic');
    assert.equal(result.text, 'anthropic recovery');
  });

  it('falls back after a provider timeout', async () => {
    process.env.OPENAI_API_KEY = 'test-openai-key';
    let calls = 0;
    globalThis.fetch = async url => {
      calls++;
      if (String(url).includes('generativelanguage.googleapis.com')) {
        const error = new Error('request timed out');
        error.name = 'TimeoutError';
        throw error;
      }
      return jsonResponse({ output_text: 'recovered', usage: {} });
    };
    const result = await generateWithFallback('prompt', 'system');
    assert.equal(result.provider, 'openai');
    assert.equal(result.text, 'recovered');
    assert.equal(calls, 3);
  });

  it('fails explicitly when every configured provider fails', async () => {
    process.env.AI_PROVIDER_MAX_RETRIES = '0';
    globalThis.fetch = async () => jsonResponse({ error: { message: 'provider unavailable' } }, 503);
    await assert.rejects(
      generateWithFallback('market prompt', 'trading rules'),
      error => error instanceof AIProvidersUnavailableError && /No analysis was generated/.test(error.message)
    );
  });


  it('routes coding and trading reasoning to GPT before Gemini when both are configured', async () => {
    process.env.OPENAI_API_KEY = 'test-openai-key';
    assert.equal(preferredProviderForTask('code_generation'), 'openai');
    assert.equal(preferredProviderForTask('trading_analysis'), 'openai');
    assert.equal(preferredProviderForTask('document_text'), 'gemini');
    const calls = [];
    globalThis.fetch = async url => {
      calls.push(String(url));
      if (String(url).includes('api.openai.com')) return jsonResponse({ output_text: 'GPT result', usage: {} });
      return geminiResponse('Gemini result');
    };
    const result = await generateForTask('code_generation', 'prompt', 'system');
    assert.equal(result.provider, 'openai');
    assert.ok(calls[0].includes('api.openai.com'));
  });

  it('runs an independent Gemini trading review and flags directional disagreement', async () => {
    process.env.OPENAI_API_KEY = 'test-openai-key';
    process.env.AI_DUAL_REVIEW_ENABLED = 'true';
    globalThis.fetch = async url => {
      if (String(url).includes('api.openai.com')) {
        return jsonResponse({ output_text: JSON.stringify({ answer: 'GPT analysis', setup: { bias: 'long' } }), usage: {} });
      }
      return jsonResponse({ output_text: JSON.stringify({ bias: 'short', agrees: false, issues: ['Opposing evidence'], reason: 'Independent review' }), usage: {} });
    };
    const result = await generateTradingAnalysis('verified candle data', 'trading analyst', 500);
    assert.equal(result.primary.provider, 'openai');
    assert.equal(result.reviewer.provider, 'gemini');
    assert.equal(result.reviewStatus, 'disagreed');
  });

  it('reports live provider health without returning credentials', async () => {
    globalThis.fetch = async () => jsonResponse({ data: [] });
    const health = await checkAIProviderHealth();
    assert.equal(health.liveChecks.gemini.reachable, true);
    assert.equal(health.liveChecks.openai.configured, false);
    assert.equal(JSON.stringify(health).includes('test-gemini-key'), false);
  });
});
