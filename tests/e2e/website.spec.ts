import { test, expect } from '@playwright/test';

test('homepage loads without any sign-in or registration controls', async ({ page }) => {
  const response = await page.goto('/');
  expect(response?.status()).toBeLessThan(400);
  await expect(page.getByRole('heading', { name: /what would you like to create/i })).toBeVisible();
  await expect(page.getByRole('button', { name: /^sign in$/i })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /create free account/i })).toHaveCount(0);
  await expect(page.getByText(/no account required\. free to use\./i)).toBeVisible();

  for (const name of ['AI Chat', 'AI Writer', 'Email Generator', 'Text Summarizer', 'Translator', 'Business Name Ideas']) {
    await expect(page.getByRole('button', { name: new RegExp(name, 'i') })).toBeVisible();
  }
});

test('each AI tool can be selected and shows its prompt editor', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('main[data-hydrated="true"]')).toBeVisible();
  for (const name of ['AI Chat', 'AI Writer', 'Email Generator', 'Text Summarizer', 'Translator', 'Business Name Ideas']) {
    const toolButton = page.locator('.tool').filter({ hasText: name }).first();
    await expect(toolButton).toBeVisible();
    await toolButton.click();
    await expect(toolButton).toHaveAttribute('aria-pressed', 'true');
  }
});


test('successful AI response is formatted and clears the prompt for the next question', async ({ page }) => {
  await page.route('**/api/generate', async route => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ result: ['# A clear answer', '', 'Here is the short explanation.', '', '- First point', '- Second point'].join('\n') })
    });
  });
  await page.goto('/');
  await expect(page.locator('main[data-hydrated="true"]')).toBeVisible();
  await page.locator('#prompt').fill('Explain this simply.');
  const generateButton = page.getByRole('button', { name: /generate with ai/i });
  await expect(generateButton).toBeEnabled({ timeout: 10000 });
  await generateButton.click();

  await expect(page.locator('#prompt')).toHaveValue('');
  await expect(page.locator('.formatted-response h2')).toHaveText('A clear answer');
  await expect(page.locator('.formatted-response ul li')).toHaveCount(2);
  await expect(page.getByRole('button', { name: 'Copy' })).toBeVisible();
});

test('public generation endpoint validates requests without requiring sign-in', async ({ request }) => {
  const response = await request.post('/api/generate', { data: { tool: 'not-a-tool', input: '' } });
  expect(response.status()).toBe(400);
  const body = await response.json();
  expect(body.error).toMatch(/choose a tool/i);
});

test('subscription page loads', async ({ page }) => {
  const response = await page.goto('/subscribe');
  expect(response?.status()).toBeLessThan(400);
  await expect(page.getByRole('heading', { name: /simple monthly access/i })).toBeVisible();
  await expect(page.getByText(/no account or registration required/i)).toBeVisible();
  await expect(page.getByText(/create an account first|please sign in/i)).toHaveCount(0);
});

test('health endpoint responds and reports AI readiness', async ({ request }) => {
  const response = await request.get('/api/health');
  expect(response.status()).toBe(200);
  const body = await response.json();
  expect(body.status).toBe('ok');
  expect(body.service).toBe('sparktools-ai');
  expect(typeof body.ready).toBe('boolean');
  expect(typeof body.dependencies?.gemini).toBe('boolean');
});

test('payment status does not require a login token', async ({ request }) => {
  const response = await request.get('/api/payment/status?id=not-a-uuid');
  expect(response.status()).not.toBe(401);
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
