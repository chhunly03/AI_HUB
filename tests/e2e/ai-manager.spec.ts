import { test, expect } from '@playwright/test';

test.describe('AI Manager Center', () => {
  test('health endpoint reports orchestration configuration', async ({ request }) => {
    const response = await request.get('/api/health');
    expect(response.ok()).toBeTruthy();
    const health = await response.json();
    expect(health.dependencies).toHaveProperty('orchestration');
  });

  test('AI Manager route renders a page or authentication gate', async ({ page }) => {
    await page.goto('/ai-manager');
    await expect(page.locator('body')).toContainText(/AI Manager|Sign in|Log in|login/i);
    const heading = page.getByRole('heading', { name: 'AI Manager Center' });
    if (await heading.count()) {
      await expect(page.getByRole('heading', { name: 'Assign a new task' })).toBeVisible();
      await expect(page.getByText('Playwright + Postman testing')).toBeVisible();
    }
  });
});
