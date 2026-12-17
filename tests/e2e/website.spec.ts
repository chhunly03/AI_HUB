import { test, expect } from '@playwright/test';

const mockUser = {
  id: '11111111-1111-4111-8111-111111111111',
  aud: 'authenticated',
  role: 'authenticated',
  email: 'sparktools-test@example.com',
  email_confirmed_at: null,
  app_metadata: { provider: 'email', providers: ['email'] },
  user_metadata: {},
  identities: [{ identity_id: '22222222-2222-4222-8222-222222222222', id: 'sparktools-test@example.com', user_id: '11111111-1111-4111-8111-111111111111', identity_data: { email: 'sparktools-test@example.com' }, provider: 'email', last_sign_in_at: new Date().toISOString(), created_at: new Date().toISOString(), updated_at: new Date().toISOString() }],
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString()
};

test('homepage loads without requiring sign-in', async ({ page }) => {
  const response = await page.goto('/');
  expect(response?.status()).toBeLessThan(400);
  await expect(page.getByRole('heading', { name: /what would you like to create/i })).toBeVisible();
  await expect(page.getByText(/no account required\. free to use\./i)).toBeVisible();
  for (const name of ['AI Chat', 'AI Writer', 'Email Generator', 'Text Summarizer', 'Translator', 'Business Name Ideas', 'Social Media Assistant']) {
    await expect(page.getByRole('button', { name: new RegExp(name, 'i') })).toBeVisible();
  }
});

test('each AI tool can be selected', async ({ page }) => {
  await page.goto('/');
  for (const name of ['AI Chat', 'AI Writer', 'Email Generator', 'Text Summarizer', 'Translator', 'Business Name Ideas', 'Social Media Assistant']) {
    const toolButton = page.locator('.tool').filter({ hasText: name }).first();
    await expect(toolButton).toBeVisible();
    await toolButton.click();
    await expect(toolButton).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#prompt')).toBeVisible();
  }
});

test('successful AI response is formatted and clears the prompt', async ({ page }) => {
  await page.route('**/api/generate', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ result: ['# A clear answer', '', 'Here is the short explanation.', '', '- First point', '- Second point'].join('\n') })
  }));
  await page.goto('/');
  await page.locator('#prompt').fill('Explain this simply.');
  await page.getByRole('button', { name: /generate with ai/i }).click();
  await expect(page.locator('#prompt')).toHaveValue('');
  await expect(page.locator('.formatted-response h2')).toHaveText('A clear answer');
  await expect(page.locator('.formatted-response ul li')).toHaveCount(2);
  await expect(page.getByRole('button', { name: 'Copy' })).toBeVisible();
});

test('signup and password login submit correctly through Supabase Auth', async ({ page }) => {
  let signupPayload: any;
  let loginPayload: any;
  await page.route('https://mock-supabase.test/auth/v1/signup', async route => {
    signupPayload = route.request().postDataJSON();
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(mockUser) });
  });
  await page.route('https://mock-supabase.test/auth/v1/token?grant_type=password', async route => {
    loginPayload = route.request().postDataJSON();
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        access_token: 'mock-access-token',
        token_type: 'bearer',
        expires_in: 3600,
        refresh_token: 'mock-refresh-token',
        user: { ...mockUser, email_confirmed_at: new Date().toISOString() }
      })
    });
  });

  await page.goto('/account');
  await page.getByPlaceholder('Email address').fill('sparktools-test@example.com');
  await page.getByPlaceholder('Password').fill('StrongTestPassword123!');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('status')).toContainText(/check your email/i);
  expect(signupPayload).toMatchObject({ email: 'sparktools-test@example.com', password: 'StrongTestPassword123!' });

  await page.getByRole('button', { name: 'I already have an account' }).click();
  await page.getByPlaceholder('Password').fill('StrongTestPassword123!');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Your account' })).toBeVisible();
  await expect(page.getByText('sparktools-test@example.com')).toBeVisible();
  expect(loginPayload).toMatchObject({ email: 'sparktools-test@example.com', password: 'StrongTestPassword123!' });
});

test('invalid credentials show a helpful login error', async ({ page }) => {
  await page.route('https://mock-supabase.test/auth/v1/token?grant_type=password', route => route.fulfill({
    status: 400,
    contentType: 'application/json',
    body: JSON.stringify({ code: 'invalid_credentials', message: 'Invalid login credentials' })
  }));
  await page.goto('/account');
  await page.getByPlaceholder('Email address').fill('wrong@example.com');
  await page.getByPlaceholder('Password').fill('WrongPassword123!');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toContainText(/email or password is incorrect/i);
});

test('public generation endpoint validates requests', async ({ request }) => {
  const response = await request.post('/api/generate', { data: { tool: 'not-a-tool', input: '' } });
  expect(response.status()).toBe(400);
  expect((await response.json()).error).toMatch(/choose a tool/i);
});

test('subscription page loads', async ({ page }) => {
  const response = await page.goto('/subscribe');
  expect(response?.status()).toBeLessThan(400);
  await expect(page.getByRole('heading', { name: /simple monthly access/i })).toBeVisible();
  await expect(page.getByText(/no account or registration required/i)).toBeVisible();
});

test('health endpoint responds', async ({ request }) => {
  const response = await request.get('/api/health');
  expect(response.status()).toBe(200);
  const body = await response.json();
  expect(body.status).toBe('ok');
  expect(body.service).toBe('sparktools-ai');
  expect(typeof body.ready).toBe('boolean');
  expect(typeof body.dependencies?.gemini).toBe('boolean');
});

test('payment status does not require a login token', async ({ request }) => {
  expect((await request.get('/api/payment/status?id=not-a-uuid')).status()).not.toBe(401);
});

test('admin payment list rejects unauthenticated requests', async ({ request }) => {
  expect((await request.get('/api/admin/payments')).status()).toBe(403);
});

test('admin payment review rejects unauthenticated requests', async ({ request }) => {
  const response = await request.post('/api/admin/payments', { data: { paymentId: '00000000-0000-4000-8000-000000000000', action: 'approve' } });
  expect(response.status()).toBe(403);
});

test('legacy payment confirmation rejects requests without its secret', async ({ request }) => {
  const response = await request.post('/api/admin/confirm-payment', { data: { transactionId: 'e2e-test', amount: '2', currency: 'USD' } });
  expect(response.status()).toBe(401);
});

test('Telegram webhook rejects requests without its secret', async ({ request }) => {
  expect((await request.post('/api/telegram/webhook', { data: {} })).status()).toBe(401);
});
