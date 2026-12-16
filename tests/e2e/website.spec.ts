import { test, expect } from '@playwright/test';

test('homepage loads and shows account controls and all six AI tools', async ({ page }) => {
  const response = await page.goto('/');
  expect(response?.status()).toBeLessThan(400);
  await expect(page.getByRole('heading', { name: /sign in or create an account/i })).toBeVisible();
  await expect(page.getByRole('button', { name: /sign in/i })).toBeVisible();
  await expect(page.getByRole('button', { name: /create free account/i })).toBeVisible();

  for (const name of ['AI Chat', 'AI Writer', 'Email Generator', 'Text Summarizer', 'Translator', 'Business Name Ideas']) {
    await expect(page.getByRole('button', { name: new RegExp(name, 'i') })).toBeVisible();
  }
});

test('account form gives validation feedback without sending a real signup', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /create free account/i }).click();
  await expect(page.getByRole('status')).toContainText(/valid email|password/i);
  await page.getByRole('button', { name: /^sign in$/i }).click();
  await expect(page.getByRole('status')).toContainText(/valid email|password/i);
});

test('subscription page loads', async ({ page }) => {
  const response = await page.goto('/subscribe');
  expect(response?.status()).toBeLessThan(400);
  await expect(page.locator('body')).not.toBeEmpty();
});

test('health endpoint responds with healthy status', async ({ request }) => {
  const response = await request.get('/api/health');
  expect(response.status()).toBe(200);
  const body = await response.json();
  expect(body.status).toBe('ok');
  expect(body.service).toBe('sparktools-ai');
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

test('payment submission does not accept unauthenticated requests', async ({ request }) => {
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

test('legacy payment confirmation endpoint rejects requests without its secret', async ({ request }) => {
  const response = await request.post('/api/admin/confirm-payment', {
    data: { transactionId: 'e2e-test', amount: '2', currency: 'USD' }
  });
  expect(response.status()).toBe(401);
});

test('Telegram webhook rejects requests without its secret', async ({ request }) => {
  const response = await request.post('/api/telegram/webhook', { data: {} });
  expect(response.status()).toBe(401);
});

// Configure TEST_USER_EMAIL and TEST_USER_PASSWORD in GitHub Actions secrets
// using a dedicated non-customer test account to exercise real login/logout.
test('test account can sign in and sign out', async ({ page }) => {
  const email = process.env.TEST_USER_EMAIL;
  const password = process.env.TEST_USER_PASSWORD;
  test.skip(!email || !password, 'Set dedicated TEST_USER_EMAIL and TEST_USER_PASSWORD repository secrets.');

  await page.goto('/');
  await page.getByLabel('Email').fill(email!);
  await page.getByLabel('Password').fill(password!);
  await page.getByRole('button', { name: /^sign in$/i }).click();
  await expect(page.getByRole('heading', { name: /free trial account|premium member/i })).toBeVisible({ timeout: 20000 });
  await page.getByRole('button', { name: /sign out/i }).click();
  await expect(page.getByRole('heading', { name: /sign in or create an account/i })).toBeVisible();
});
