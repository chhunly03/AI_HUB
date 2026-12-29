import { test, expect } from '@playwright/test';

const mockUser = { id: '11111111-1111-4111-8111-111111111111', email: 'sparktools-test@example.com' };

test('homepage loads without requiring sign-in', async ({ page }) => {
  const response = await page.goto('/');
  expect(response?.status()).toBeLessThan(400);
  await expect(page.getByRole('heading', { name: /what would you like to create/i })).toBeVisible();
  await expect(page.getByText(/no account required\. free to use\./i)).toBeVisible();
  for (const name of ['AI Chat', 'AI Writer', 'Email Generator', 'Text Summarizer', 'Translator', 'Business Name Ideas', 'Social Media Assistant', 'Code Assistant', 'Grammar & Rewrite', 'Study Tutor', 'Business Planner']) {
    await expect(page.getByRole('button', { name: new RegExp(name, 'i') })).toBeVisible();
  }
});

test('every AI tool can be selected', async ({ page }) => {
  await page.goto('/');
  for (const name of ['AI Chat', 'AI Writer', 'Email Generator', 'Text Summarizer', 'Translator', 'Business Name Ideas', 'Social Media Assistant', 'Code Assistant', 'Grammar & Rewrite', 'Study Tutor', 'Business Planner']) {
    const tool = page.locator('button.tool').filter({ hasText: name }).first();
    await tool.click();
    await expect(tool).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#prompt')).toBeVisible();
    await expect(page.locator('.chosen')).toContainText(name);
  }
});

test('successful AI response is rendered and clears the prompt', async ({ page }) => {
  await page.route('**/api/generate', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ result: '# A clear answer\\n\\nHere is the short explanation.\\n\\n- First point\\n- Second point' })
  }));
  await page.goto('/');
  await page.locator('#prompt').fill('Explain this simply.');
  await page.getByRole('button', { name: /generate with ai/i }).click();
  await expect(page.locator('.formatted-response h2')).toHaveText('A clear answer');
  await expect(page.locator('.formatted-response ul li')).toHaveCount(2);
  await expect(page.locator('#prompt')).toHaveValue('');
  await expect(page.getByRole('button', { name: 'Copy' })).toBeVisible();
});

test('registration and login use the application auth API', async ({ page }) => {
  await page.route('**/api/auth/me', route => route.fulfill({ json: { user: null } }));
  await page.route('**/api/auth/register', route => route.fulfill({ json: { user: mockUser } }));
  await page.route('**/api/auth/login', route => route.fulfill({ json: { user: mockUser } }));
  await page.goto('/account');
  await page.getByPlaceholder('Email address').fill(mockUser.email);
  await page.getByPlaceholder('Your password').fill('StrongTestPassword123!');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
});

test('invalid credentials show a helpful login error', async ({ page }) => {
  await page.route('**/api/auth/me', route => route.fulfill({ json: { user: null } }));
  await page.route('**/api/auth/login', route => route.fulfill({
    status: 401, json: { error: 'Email or password is incorrect.' }
  }));
  await page.goto('/account');
  await page.getByPlaceholder('Email address').fill('wrong@example.com');
  await page.getByPlaceholder('Your password').fill('WrongPassword123!');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toContainText(/email or password is incorrect/i);
});

test('core trading and training workspaces load', async ({ page }) => {
  for (const path of ['/trading', '/training', '/future-trade-zones', '/trading/accuracy', '/trading/intelligence', '/paper-trading']) {
    const response = await page.goto(path);
    expect(response?.status(), path + ' should load').toBeLessThan(400);
  }
});

test('public generation endpoint validates requests', async ({ request }) => {
  const response = await request.post('/api/generate', { data: { tool: 'not-a-tool', input: '' } });
  expect(response.status()).toBe(400);
  expect((await response.json()).error).toMatch(/choose a tool/i);
});

test('health endpoint reports configured service state', async ({ request }) => {
  const response = await request.get('/api/health');
  expect(response.status()).toBe(200);
  const body = await response.json();
  expect(body.status).toBe('ok');
  expect(body.service).toBe('sparktools-ai');
  expect(typeof body.ready).toBe('boolean');
  expect(typeof body.dependencies?.gemini).toBe('boolean');
});

test('model training actions require authentication', async ({ request }) => {
  expect((await request.post('/api/trading/training', { data: { symbol: 'BTCUSDT', timeframe: '1h' } })).status()).toBe(401);
});

test('paper trading requires authentication', async ({ request }) => {
  expect((await request.get('/api/paper-trading')).status()).toBe(401);
  expect((await request.post('/api/paper-trading', { data: {} })).status()).toBe(401);
});

test('account history requires authentication', async ({ request }) => {
  expect((await request.get('/api/account/history')).status()).toBe(401);
});
