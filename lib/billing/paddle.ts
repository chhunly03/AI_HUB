import 'server-only';

import { createHmac, timingSafeEqual } from 'node:crypto';

export function paddleApiBase() {
  return process.env.PADDLE_ENVIRONMENT === 'production'
    ? 'https://api.paddle.com'
    : 'https://sandbox-api.paddle.com';
}

export function paddlePriceForPlan(plan: 'pro' | 'business') {
  return plan === 'pro' ? process.env.PADDLE_PRO_PRICE_ID : process.env.PADDLE_BUSINESS_PRICE_ID;
}

export function paddlePlanForPrice(priceId: string): 'pro' | 'business' | null {
  if (priceId && priceId === process.env.PADDLE_PRO_PRICE_ID) return 'pro';
  if (priceId && priceId === process.env.PADDLE_BUSINESS_PRICE_ID) return 'business';
  return null;
}

export function verifyPaddleSignature(rawBody: string, signatureHeader: string | null) {
  const secret = process.env.PADDLE_WEBHOOK_SECRET;
  if (!secret || !signatureHeader) return false;
  const fields = signatureHeader.split(';').map(part => part.trim());
  const timestamp = fields.find(part => part.startsWith('ts='))?.slice(3);
  const signatures = fields.filter(part => part.startsWith('h1=')).map(part => part.slice(3));
  if (!timestamp || !/^\d+$/.test(timestamp) || signatures.length === 0) return false;
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;
  const expected = createHmac('sha256', secret).update(`${timestamp}:${rawBody}`).digest('hex');
  const expectedBuffer = Buffer.from(expected, 'hex');
  return signatures.some(value => {
    if (!/^[a-f0-9]{64}$/i.test(value)) return false;
    const supplied = Buffer.from(value, 'hex');
    return supplied.length === expectedBuffer.length && timingSafeEqual(supplied, expectedBuffer);
  });
}

export async function paddleApiRequest(path: string, init: RequestInit = {}) {
  const apiKey = process.env.PADDLE_API_KEY;
  if (!apiKey) throw new Error('Paddle server API key is not configured.');
  const response = await fetch(`${paddleApiBase()}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      ...init.headers,
    },
    cache: 'no-store',
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    console.error('Paddle API request failed:', response.status, data);
    throw new Error('The billing provider could not complete this request.');
  }
  return data;
}
