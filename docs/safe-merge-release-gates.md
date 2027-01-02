# AI_HUB safe-merge and release gates

## Goal

A change is not ready for `main` merely because code was generated or committed. It is ready only after the exact pull-request commit has passed the required automated checks, relevant browser/API tests, and an independent review. This process reduces regressions; it cannot mathematically guarantee zero defects.

## Required development sequence

1. **Create an isolated feature branch.** Start from the latest `main`. Do not push unverified feature work directly to `main`.
2. **Record acceptance criteria before coding.** Include expected UI behavior, API request/response contracts, persistence expectations, authorization rules, migration impact, and explicit non-goals.
3. **Inspect before editing.** Read the current implementation, callers, tests, database schema/migrations, environment variables, and recent failures. Keep changes small and avoid unrelated refactors.
4. **Implement with regression tests.** Add or update unit tests for changed logic and API tests for changed contracts. Never replace a failing assertion with a weaker assertion merely to get a green run.
5. **Run automated checks.** Require TypeScript typecheck, unit tests, Next.js production build, Python compilation and pytest. Preserve test reports as CI artifacts.
6. **Run integration tests.** Verify Manager task creation, stage execution, authorization, persistence, event history, retry behavior, and failure handling against an isolated test environment. Use Playwright for real UI interactions and API-level tests for server routes. Tests that need credentials must use dedicated test secrets and test accounts; never silently pass when secrets are missing.
7. **Independent review.** A reviewer other than the implementation agent checks the diff against acceptance criteria, JSX/React structure, API schemas/status codes, auth/ownership checks, database migration safety/idempotency, secrets, concurrency, error paths, and regressions.
8. **Fix and repeat.** Every actionable finding goes back to implementation. Re-run all affected tests and the complete required suite after the final code change. A result from an earlier commit does not validate a later commit.
9. **Open a pull request.** Include a concise change summary, test evidence, migration/environment steps, known limitations, and rollback notes. Keep it open if any required check is pending or failing.
10. **Merge only when green.** Require all named status checks, no unresolved blocking review comments, and the latest PR head commit to be the one tested. Prefer squash merge. Re-run checks after resolving conflicts or updating the branch.
11. **Post-merge verify.** Confirm the merge commit's CI result and perform a smoke check of the deployed environment separately. CI success does not prove production secrets, external providers, database state, or deployment health.

## Merge-blocking checklist

- [ ] PR targets `main` and is based on the latest `main`.
- [ ] TypeScript typecheck passes.
- [ ] Unit tests pass.
- [ ] Next.js production build passes.
- [ ] Python compile and pytest pass.
- [ ] Relevant Playwright tests pass with real UI assertions.
- [ ] API tests cover success, validation, unauthorized, forbidden/ownership, persistence, and failure cases.
- [ ] Database migrations are reviewed and tested on a disposable database; rollback/recovery is documented.
- [ ] Independent review is complete; blocking findings are fixed.
- [ ] CI checks are green on the latest PR commit.
- [ ] No secrets, credentials, private data, or generated model artifacts are committed.
- [ ] Required runtime environment variables and migration steps are documented.
- [ ] Post-merge smoke check owner and rollback path are known.

## GitHub repository settings (owner action)

Configure a branch ruleset or branch protection rule for `main` in GitHub:
- Require a pull request before merging.
- Require the status checks `TypeScript, unit tests and production build` and `Python AI-service tests`.
- Require the browser-test workflow's `browser-tests` check once its current test failures and test-environment prerequisites are fixed.
- Require at least one approval where team size permits; dismiss stale approvals when new commits are pushed.
- Require conversation resolution and branch to be up to date before merging.
- Block force pushes and deletion of `main`.
- Restrict bypass permissions to trusted repository administrators.

A workflow file alone does not enforce branch protection. Confirm the ruleset is active in GitHub repository settings; do not assume it is enabled.

## Current known CI baseline (commit b223970)

The last observed CI run did not pass:
- TypeScript, unit tests, and Next.js production build passed.
- Python tests failed during collection because `matplotlib` was imported by `app/training/engine.py` but missing from `ai-service/requirements.txt`.
- Playwright reported 6 failures and 8 passes. Failures included Manager page heading mismatch, manager task API returning 401 instead of the test's expected 200, AI tool selection assertion, and tests timing out on AI/auth flows. The test job had empty `TEST_USER_EMAIL`, `TEST_USER_PASSWORD`, and `OPENAI_API_KEY` secrets. These are real test failures and must be investigated; they must not be hidden or marked as passed.

The Python dependency addition in this change addresses the specific missing import only. The complete Python suite must run on the pull request before merge. The Playwright issues remain open until the tests are aligned with the real UI and run using a properly isolated test configuration.

## Honest completion reporting

Report exact commit SHA, exact CI run, passed/failed/skipped counts, and unresolved risks. Never claim a test ran if it was not executed, and never claim a feature works based only on generated code or an AI review.
