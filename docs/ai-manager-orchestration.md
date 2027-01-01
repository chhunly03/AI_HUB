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
8. Main AI Manager performs final verification against acceptance criteria and recorded evidence.
9. AI Summary Analyst reads all stage results and evidence, then writes the owner-facing final report to `final_report`.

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

## GitHub repository-write executor

The Implementation stage requires a server-side `AI_MANAGER_GITHUB_TOKEN`. The token must be authorized to read repository contents and create branches, commits, and pull requests (Contents: Read and write; Pull requests: Read and write). Configure `AI_MANAGER_GITHUB_REPOSITORY=chhunly03/AI_HUB` and `AI_MANAGER_GITHUB_BRANCH=main` alongside it. For local development, put these values in `.env.local` and restart `npm run dev`. For a hosted app, add them to the hosting provider's server-side environment settings and redeploy. Never use a `NEXT_PUBLIC_` variable for the token.

If the token is missing or lacks permissions, the Implementation work item remains blocked and the Manager UI displays the executor's actual error. After correcting the server configuration, use **Run next AI agent** to retry the implementation stage. The executor creates a branch and pull request; it does not push generated implementation changes directly to `main` or merge a pull request automatically.

## Gemini stage execution (initial adapter)

The task detail panel includes **Run next AI agent** and runs eight persisted stages, ending with the AI Summary Analyst. The summary is generated only after final verification and is stored in the task's `final_report` field. It calls the authenticated server route `POST /api/manager/tasks/{taskId}/execute`, which runs queued planning stages sequentially with the server-side `GEMINI_API_KEY` and stores each output in the corresponding work item's `result` field. The Main Manager and Sub-Manager produce plans; the Implementation Engineer produces a code/change proposal.

This is an initial, request-driven execution adapter, not a continuously running background daemon. Keep the Manager page open while the action runs. The implementation stage intentionally stops the task as **blocked** after producing its proposal: the current app does not yet have a safe GitHub repository-write adapter to apply generated code to files. It must not claim files were changed. QA execution, independent review of actual diffs, automatic fix/retest, and final verification require repository access and a real test runner integration. The UI reports this boundary instead of fabricating completion.

Required server environment: `GEMINI_API_KEY`, `SUPABASE_URL`, and `SUPABASE_SERVICE_ROLE_KEY`. Never expose these values to browser code.
