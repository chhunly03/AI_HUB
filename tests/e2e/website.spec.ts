import { test, expect } from '@playwright/test';

const supabaseConfigured = Boolean(
  process.env.NEXT_PUBLIC_SUPABASE_URL &&
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
);

test('homepage loads, reports account configuration, and shows all six AI tools', async ({ page }) => {
  const response = await page.goto('/');
  expect(response?.status()).toBeLessThan(400);
  await expect(page.getByRole('heading', { name: /sign in or create an account/i })).toBeVisible();

  if (supabaseConfigured) {
    await expect(page.getByRole('button', { name: /^sign in$/i })).toBeEnabled();
    await expect(page.getByRole('button', { name: /create free account/i })).toBeEnabled();
  } else {
    await expect(page.getByRole('alert')).toContainText(/account service is not configured/i);
    await expect(page.getByRole('button', { name: /^sign in$/i })).toBeDisabled();
    await expect(page.getByRole('button', { name: /create free account/i })).toBeDisabled();
  }

  for (const name of ['AI Chat', 'AI Writer', 'Email Generator', 'Text Summarizer', 'Translator', 'Business Name Ideas']) {
    await expect(page.getByRole('button', { name: new RegExp(name, 'i') })).toBeVisible();
  }
});

test('account form validates input or clearly blocks when Supabase is not configured', async ({ page }) => {
  await page.goto('/');
  if (!supabaseConfigured) {
    await expect(page.getByRole('alert')).toContainText(/account service is not configured/i);
    await expect(page.getByRole('button', { name: /^sign in$/i })).toBeDisabled();
    return;
  }
  await page.getByRole('button', { name: /create free account/i }).click();
  await expect(page.getByRole('status')).toContainText(/valid email|password/i);
  await page.getByRole('button', { name: /^sign in$/i }).click();
  await expect(page.getByRole('status')).toContainText(/valid email|password/i);
});

test('each AI tool can be selected and shows its prompt editor', async ({ page }) => {
  await page.goto('/');
  for (const name of ['AI Chat', 'AI Writer', 'Email Generator', 'Text Summarizer', 'Translator', 'Business Name Ideas']) {
    await page.getByRole('button', { name: new RegExp(name, 'i') }).click();
    await expect(page.getByLabel('WHAT DO YOU NEED HELP WITH?')).toBeVisible();
    await expect(page.getByText(new RegExp('Selected tool:.*' + name, 'i'))).toBeVisible();
  }
});

test('generation explains that sign-in is required', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('WHAT DO YOU NEED HELP WITH?').fill('Test prompt');
  await page.getByRole('button', { name: /generate with ai/i }).click();
  await expect(page.getByText(/create a free account or sign in/i)).toBeVisible();
});

test('subscription page loads and explains receipt review', async ({ page }) => {
  const response = await page.goto('/subscribe');
  expect(response?.status()).toBeLessThan(400);
  await expect(page.getByRole('heading', { name: /simple monthly access/i })).toBeVisible();
  await expect(page.getByText(/manual payment review/i)).toBeVisible();
});

test('health endpoint responds', async ({ request }) => {
  const response = await request.get('/api/health');
  expect(response.status()).toBe(200);
  const body = await response.json();
  expect(body.status).toBe('ok');
  expect(body.service).toBe('sparktools-ai');
  expect(typeof body.ready).toBe('boolean');
  expect(typeof body.dependencies?.supabase).toBe('boolean');
  expect(typeof body.dependencies?.gemini).toBe('boolean');
});

test('AI generation rejects unauthenticated requests', async ({ request }) => {
  const response = await request.post('/api/generate', {
    data: { tool: 'chat', input: 'Safe automated test: do not generate.' }
  });
  expect(response.status()).toBe(401);
});

test('payment status rejects unauthenticated requests', async ({ request }) => {
  const response = await request.get('/api/payment/status');
  expect(response.status()).toBe(401);
});

test('payment submission rejects unauthenticated requests', async ({ request }) => {
  const response = await request.post('/api/payment/submit', { multipart: {} });
  expect([401, 503]).toContain(response.status());
});

test('admin payment list rejects unauthenticated requests', async ({ request }) => {
  const response = await request.get('/api/admin/payments');
  expect(response.status()).toBe(403);
});

test('admin payment review rejects unauthenticated requests', async ({ request }) => {
  const response = await request.post('/api/admin/payments', {
    data: { paymentId: '00000000-0000-4000-8000-000000000000', action: 'approve' }
  });
  expect(response.status()).toBe(403);
});

test('legacy payment confirmation rejects requests without its secret', async ({ request }) => {
  const response = await request.post('/api/admin/confirm-payment', {
    data: { transactionId: 'e2e-test', amount: '2', currency: 'USD' }
  });
  expect(response.status()).toBe(401);
});

test('Telegram webhook rejects requests without its secret', async ({ request }) => {
  const response = await request.post('/api/telegram/webhook', { data: {} });
  expect(response.status()).toBe(401);
});

// Dedicated non-customer credentials are required for a real auth round trip.
test('test account can sign in and sign out', async ({ page }) => {
  const email = process.env.TEST_USER_EMAIL;
  const password = process.env.TEST_USER_PASSWORD;
  test.skip(!email || !password, 'Set dedicated TEST_USER_EMAIL and TEST_USER_PASSWORD repository secrets.');
  test.skip(!supabaseConfigured, 'Supabase public environment variables are not configured in CI.');

  await page.goto('/');
  await page.getByLabel('Email').fill(email!);
  await page.getByLabel('Password').fill(password!);
  await page.getByRole('button', { name: /^sign in$/i }).click();
  await expect(page.getByRole('heading', { name: /free trial account|premium member/i })).toBeVisible({ timeout: 20000 });
  await page.getByRole('button', { name: /sign out/i }).click();
  await expect(page.getByRole('heading', { name: /sign in or create an account/i })).toBeVisible();
});
