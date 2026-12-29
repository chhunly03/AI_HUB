# AI_HUB Manager Command Center

The Manager workspace is available at `/manager` for signed-in users.

## Workflow

1. The project owner submits a task with priority and optional acceptance criteria.
2. Main AI Manager receives it and creates a work plan.
3. Engineering Sub-Manager coordinates specialist roles.
4. Implementation Staff builds the feature.
5. QA Staff verifies frontend workflows with Playwright and backend APIs with Postman.
6. Independent Review checks requirements, security, regressions and evidence.
7. Feedback & Fix Staff addresses findings and requests another test/review cycle.
8. Main AI Manager performs final verification and reports the result to the owner.

## Persistence setup

Run `supabase/ai_manager.sql` in the Supabase SQL editor after `supabase/custom_auth.sql`. The migration creates owner-scoped task records, work items and append-only event history. The API uses the server-only service-role key and checks the existing application session before owner-scoped reads and task creation. Set a high-entropy `AI_MANAGER_WORKER_SECRET` server-side before enabling worker progress updates; the task update endpoint requires this secret as a bearer token and uses a constant-time comparison.

## QA tools

- Playwright browser tests live in `tests/e2e/` and run with `npm run test:e2e`.
- Import `postman/AI_HUB_Manager.postman_collection.json` into Postman. Configure `baseUrl`, `sessionCookie` (signed-in `sparktools_session` cookie) and `workerSecret` (`AI_MANAGER_WORKER_SECRET`). The collection exercises task creation, role work-item updates, required Playwright/Postman evidence, independent review and final verification.
- A testing work item cannot be marked passed without both `playwright:` and `postman:` evidence references. Independent review must include a written result. Final verification cannot pass until required implementation, testing and review work items have passed.

## Important current boundary

This first implementation is the persisted task intake, role-assignment, progress and audit foundation. Creating a task creates the role work queue; it does **not** start independent LLM workers, run Playwright/Postman, modify code, or certify completion. Those capabilities require worker execution adapters, scoped tool credentials, a job runner and test environment integration. The UI explicitly avoids representing queued assignments as completed work. Do not mark a task complete without actual run evidence.

## Safety and acceptance

- A reviewer must be independent from the implementation role.
- Test results must include real command/run evidence.
- Failed checks should return to feedback/fix and be retested.
- Unresolved problems remain blocked and are reported honestly.
- Never expose Supabase service-role credentials to the browser.
- Production deployment and financial actions require separate owner authorization.
