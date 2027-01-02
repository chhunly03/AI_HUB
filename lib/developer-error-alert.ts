import { randomUUID } from 'node:crypto';

type AlertInput = {
  error: unknown;
  source: string;
  request?: Request;
  status?: number;
  context?: Record<string, string | number | boolean | null | undefined>;
};

const recentAlerts = new Map<string, number>();
const REDACT = /(authorization|cookie|token|secret|password|api[_-]?key|service[_-]?role)/i;

function safeText(value: unknown, max = 700): string {
  const text = value instanceof Error ? value.message : String(value ?? 'Unknown error');
  return text
    .replace(/https?:\/\/[^\s?]+\?[^\s]+/gi, '[URL with query redacted]')
    .replace(/\b(sk-[A-Za-z0-9_-]{12,}|AIza[\w-]{20,}|gh[pousr]_[A-Za-z0-9_]{20,})\b/g, '[secret redacted]')
    .replace(/[\r\n\t]+/g, ' ')
    .slice(0, max);
}

export async function notifyDeveloperError(input: AlertInput): Promise<void> {
  const token = process.env.TELEGRAM_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) {
    console.error('[developer-alert] TELEGRAM_TOKEN or TELEGRAM_CHAT_ID is not configured.');
    return;
  }

  const errorMessage = safeText(input.error);
  const fingerprint = [input.source, errorMessage, input.status ?? ''].join('|');
  const now = Date.now();
  const lastSent = recentAlerts.get(fingerprint) ?? 0;
  if (now - lastSent < 60_000) return;
  recentAlerts.set(fingerprint, now);
  for (const [key, timestamp] of recentAlerts) {
    if (now - timestamp > 10 * 60_000) recentAlerts.delete(key);
  }

  const url = input.request ? new URL(input.request.url) : null;
  const requestId = input.request?.headers.get('x-request-id') ||
    input.request?.headers.get('x-vercel-id') || randomUUID();
  const context = Object.entries(input.context ?? {})
    .filter(([key, value]) => !REDACT.test(key) && value !== undefined && value !== null)
    .slice(0, 8)
    .map(([key, value]) => `${safeText(key, 50)}: ${safeText(value, 160)}`);

  const lines = [
    '🚨 AI_HUB developer error',
    `Environment: ${safeText(process.env.VERCEL_ENV || process.env.NODE_ENV || 'unknown', 40)}`,
    `Source: ${safeText(input.source, 120)}`,
    ...(input.status ? [`HTTP status: ${input.status}`] : []),
    ...(url ? [`Endpoint: ${safeText(url.pathname, 180)}`] : []),
    `Time: ${new Date(now).toISOString()}`,
    `Request ID: ${safeText(requestId, 100)}`,
    `Error: ${errorMessage}`,
    ...context,
  ];

  try {
    const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text: lines.join('\n'), disable_web_page_preview: true }),
      signal: AbortSignal.timeout(5000),
      cache: 'no-store',
    });
    const result = await response.json().catch(() => null);
    if (!response.ok || result?.ok !== true) {
      console.error('[developer-alert] Telegram delivery failed:', response.status);
    }
  } catch (notificationError) {
    console.error('[developer-alert] Could not send Telegram alert:', safeText(notificationError, 180));
  }
}
