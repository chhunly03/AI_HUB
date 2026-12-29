# AI_HUB AI Manager workflow

## Roles

1. **Main AI Manager** — receives the owner's task, delegates to the Sub-Manager, checks evidence independently and sends the final report.
2. **Sub-Manager** — decomposes work into implementation, testing, review, feedback and fix assignments.
3. **Implementation Staff** — changes code and submits commit/changed-file evidence.
4. **Testing Staff** — runs Playwright for browser/UI/E2E behavior and Postman for API behavior.
5. **Review Staff** — independently reviews requirements, code quality, security and test evidence. It must not be the implementation identity.
6. **Feedback Staff** — turns failed tests and review findings into actionable defects.
7. **Fix Staff** — fixes defects and returns the task to testing.

## Workflow

`PLANNED -> IMPLEMENTING -> TESTING -> REVIEWING -> VERIFYING -> COMPLETED`

Failure path: `TESTING/REVIEWING -> FIXING -> TESTING`. A task may be moved to `BLOCKED` only with a recorded blocker.

The API enforces stage ordering, distinct role identities, Playwright and Postman evidence, independent review approval, and final Main Manager verification. Every transition is stored in a SQLite event log.

## Configuration

Set a strong server-only `ORCHESTRATION_API_KEY` in both the AI service and Next.js server environment. The key is forwarded only by the authenticated Next.js proxy; never expose it as a `NEXT_PUBLIC_*` variable. Set `ORCHESTRATION_DB_PATH=/srv/data/orchestration.sqlite3`; Docker Compose stores it in the existing persistent `forecast_data` volume.

## Testing

- Python workflow/security tests: `cd ai-service && pytest -q`
- Browser checks: `npm run test:e2e`
- API collection: import `postman/AI_HUB.postman_collection.json` into Postman, configure `baseUrl` and `orchestrationKey`, then run it against a local/test environment.

## Current capability boundary

This release adds the auditable orchestration foundation and dashboard. Agent identities are accountable workflow roles; they do not by themselves launch independent LLM coding agents or execute shell commands. A future worker-runtime integration must provide scoped tool permissions, isolated workspaces, actual Playwright/Postman execution, and verifiable evidence before the system can truthfully claim autonomous implementation. Production deployment and financial actions remain separate approval gates.
