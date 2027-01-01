import { test, expect } from '@playwright/test';

const taskId = 'manager-task-test-0001';
const workItems = [
  ['main_manager','Main Manager — intake and task planning','Main AI Manager','passed'],
  ['sub_manager','Sub-Manager — delegation and coordination','Engineering Sub-Manager','passed'],
  ['implementation','Implementation Staff — build the feature','Implementation Engineer','passed'],
  ['testing','Testing Staff — verify frontend and backend','QA Engineer (Playwright + Postman)','passed'],
  ['review','Review Staff — independent quality review','Independent Code Reviewer','passed'],
  ['feedback_fix','Feedback and Fix Staff — defect correction loop','Defect Triage and Fix Engineer','skipped'],
  ['verification','Main Manager — final independent verification','Main AI Manager','queued'],
  ['ai_summary','AI Summary — final owner report','AI Summary Analyst','queued']
].map(([role_key,title,assigned_agent,status],index)=>({
  id: 'work-'+index, role_key, title, assigned_agent, status,
  instructions: 'Complete the assigned stage and attach evidence.', attempt: 1
}));

test('Manager Command Center assigns and displays the specialist workflow', async ({ page }) => {
  let created = false;
  await page.route('**/api/manager/tasks', async route => {
    if (route.request().method() === 'POST') {
      created = true;
      const body = route.request().postDataJSON();
      expect(body.title).toBe('Add a new portfolio widget');
      expect(body.acceptance_criteria).toContain('Playwright and Postman tests pass');
      await route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({
        task: { id: taskId, title: body.title, status: 'queued', created_at: new Date().toISOString() },
        pipeline: workItems
      }) });
      return;
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
      status: 'ok',
      tasks: created ? [{
        id: taskId, title: 'Add a new portfolio widget',
        description: 'Add a small portfolio summary widget.',
        priority: 'normal', status: 'in_progress', current_stage: 'execution',
        created_at: new Date().toISOString(), ai_manager_work_items: workItems,
        ai_manager_events: [{ id: 'event-1', actor_role: 'main_manager', event_type: 'delegated', message: 'Assigned the specialist workflow.', created_at: new Date().toISOString() }]
      }] : []
    }) });
  });

  await page.goto('/manager');
  await expect(page.getByRole('heading', { name: /AI Manager/i })).toBeVisible();
  await page.getByLabel('Task title').fill('Add a new portfolio widget');
  await page.getByLabel('Task details').fill('Add a small portfolio summary widget.');
  await page.getByLabel(/Acceptance criteria/i).fill('Playwright and Postman tests pass');
  await page.getByRole('button', { name: /Assign to Main AI Manager/i }).click();

  await expect(page.getByRole('status')).toContainText(/specialist workflow/i);
  await expect(page.getByText('Add a new portfolio widget')).toBeVisible();
  await expect(page.getByText('Testing · Playwright / Postman')).toBeVisible();
  await expect(page.getByText('Independent Review')).toBeVisible();
  await expect(page.getByText('Feedback & Fix')).toBeVisible();
  await expect(page.getByText('Final Verification')).toBeVisible();
  await expect(page.getByText('AI Summary')).toBeVisible();
});

test('API smoke test endpoint responds correctly with status ok', async ({ request }) => {
  const response = await request.get('/api/manager/tasks');
  expect(response.status()).toBe(200);
  const body = await response.json();
  expect(body).toHaveProperty('status', 'ok');
});

test('worker progress endpoint rejects requests without the worker secret', async ({ request }) => {
  const response = await request.patch('/api/manager/tasks/00000000-0000-4000-8000-000000000000', {
    data: { work_item_id: '00000000-0000-4000-8000-000000000001', status: 'passed', message: 'No auth' }
  });
  expect(response.status()).toBe(401);
});