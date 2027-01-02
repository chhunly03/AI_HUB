# AI_HUB Manager Command Center

The Manager workspace is available at `/manager` for signed-in users.

## Verified delivery workflow

AI Manager follows a feature-branch workflow. It must never write generated changes directly to `main`.

1. **Create a feature branch** from the configured base branch before writing source changes.
2. **Implementation** inspects the selected existing files and commits focused changes to the feature branch.
3. **Automated checks** run TypeScript, unit tests, the Next.js production build, Python compilation and Python tests.
4. **Browser and API testing** runs the Playwright Manager UI/API suite. Task-specific API checks should cover task creation, execution and persistence.
5. **Independent code review** evaluates the actual pull-request diff, API contracts, database migrations, JSX and regressions. AI-generated review text without diff evidence is not approval.
6. **Fix and retest** sends failures back to implementation/feedback-fix and reruns all affected checks. A failed or missing required check blocks delivery.
7. **Merge to main** is allowed only after required CI checks pass and an independent human/repository review approves the pull request. The AI Manager does not bypass GitHub branch protection or merge an unverified change.
8. **AI Summary** reports the branch, pull request, changed files, check outcomes, review status, merge status and remaining blockers. It must not mark a change merged unless GitHub confirms the merge.

The current persisted workflow includes Main Manager, Sub-Manager, Implementation, Testing, Independent Review, Feedback & Fix, Final Verification and AI Summary. Planning stages are not proof that code was implemented or tested. Evidence must come from actual GitHub commits, CI runs, test output and review records.

## Legacy database compatibility

New task creation detects the specific PostgreSQL check-constraint violation for the `ai_summary` role. If an existing database still has the older role constraint, the API retries creation with the first seven workflow stages instead of failing the entire task. In that compatibility mode, the AI Summary Analyst runs immediately after final verification and stores its report in `ai_manager_tasks.final_report`; it does not require a separate `ai_summary` work-item row. This is a runtime fallback, not a replacement for the migration. Apply `supabase/migrations/20270102_fix_ai_manager_summary_role_constraint.sql` to restore the dedicated eighth stage.

## Persistence setup

Run `supabase/ai_manager.sql` in the Supabase SQL editor after `supabase/custom_auth.sql`. The migration creates owner-scoped task records, work items and append-only event history. If this database already has the AI Manager tables from an earlier version, also run `supabase/migrations/20270102_fix_ai_manager_summary_role_constraint.sql` in the Supabase SQL Editor. It safely replaces the role check constraint to include the `ai_summary` final-report stage; without it, task creation fails when the API inserts the eighth workflow item. The API uses the server-only service-role key and checks the existing application session before owner-scoped reads and task creation. Set a high-entropy `AI_MANAGER_WORKER_SECRET` server-side before enabling worker progress updates; the task update endpoint requires this secret as a bearer token and uses a constant-time comparison.

## Automated checks

The GitHub Actions workflow `.github/workflows/ci.yml` runs on pull requests targeting `main` and pushes to `main`. It includes:

- `npm run typecheck`
- `npm run test:unit`
- `npm run build`
- `npm run test:e2e` with Playwright Chromium
- `python -m compileall -q app tests` and `pytest -q` in `ai-service`

A workflow being defined is not evidence that a particular commit passed. The pull request must show successful completed checks. The Playwright suite must be extended when task-specific task-creation, execution and persistence coverage is required; existing mocked UI tests do not replace live Supabase integration tests.

## Repository protection required

To make the merge gate enforceable, configure GitHub repository rules for `main`:

- Require a pull request before merging.
- Require at least one approval from someone other than the implementation author.
- Require the `verify`, `manager-e2e` and `ai-service-tests` checks to pass.
- Require branches to be up to date before merging.
- Block force pushes and direct pushes to `main`.
- Do not allow administrators or automation tokens to bypass these rules unless the owner intentionally approves an exception.

The workflow file adds checks, but repository rules are a GitHub repository setting and cannot be enabled by a source-code commit alone. Verify the exact check names in the first pull-request run before selecting them as required checks.

## QA tools and evidence

- Playwright browser tests live in `tests/e2e/` and run with `npm run test:e2e`.
- Import `postman/AI_HUB_Manager.postman_collection.json` into Postman. Configure `baseUrl`, `sessionCookie` (signed-in `sparktools_session` cookie) and `workerSecret` (`AI_MANAGER_WORKER_SECRET`). The collection exercises task creation, role work-item updates, required Playwright/Postman evidence, independent review and final verification.
- A testing work item cannot be marked passed without both `playwright:` and `postman:` evidence references. Independent review must include a written result. Final verification cannot pass until required implementation, testing and review work items have passed.
- Never label tests as passed without actual command output or a completed CI run.

## Safety and acceptance

- A reviewer must be independent from the implementation role.
- Failed checks return to feedback/fix and must be retested.
- Unresolved problems remain blocked and are reported honestly.
- Never expose Supabase service-role or GitHub credentials to browser code.
- Production deployment and financial actions require separate owner authorization.

## GitHub repository-write executor

The Implementation stage requires a server-side `AI_MANAGER_GITHUB_TOKEN`. The token must be authorized to read repository contents and create branches, commits, and pull requests (Contents: Read and write; Pull requests: Read and write). Configure `AI_MANAGER_GITHUB_REPOSITORY=chhunly03/AI_HUB` and `AI_MANAGER_GITHUB_BRANCH=main` alongside it. For local development, put these values in `.env.local` and restart `npm run dev`. Never use a `NEXT_PUBLIC_` variable for the token.

The executor creates a dedicated feature branch and pull request; it does not push generated implementation changes directly to `main` or merge automatically. A successful implementation commit is not considered verified until the CI checks and independent review are complete.

## AI stage execution

The task detail panel includes **Run next AI agent** and runs eight persisted stages, ending with the AI Summary Analyst. The summary is generated after final verification and stored in the task's `final_report` field. The route `POST /api/manager/tasks/{taskId}/execute` runs the next queued stage and persists its output.

This is request-driven execution, not a continuously running background daemon. Keep the Manager page open while a stage runs. AI planning and review outputs are not substitutes for real source diffs, test runs, CI results or repository approvals. The Manager must report missing evidence and must not claim a merge unless GitHub confirms it.

Required server environment: `GEMINI_API_KEY`, `SUPABASE_URL`, and `SUPABASE_SERVICE_ROLE_KEY`. The GitHub executor additionally needs `AI_MANAGER_GITHUB_TOKEN`, `AI_MANAGER_GITHUB_REPOSITORY` and `AI_MANAGER_GITHUB_BRANCH`. Never expose these values to browser code.
