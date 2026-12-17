# SparkTools AI 3.0 — All-in-One AI Workspace

## Delivered in this GitHub update

- Added an AI Document Studio at `/documents` with six document workflows: blog article, professional email, resume content, business proposal, rewrite and report.
- Document drafts use the existing authenticated-aware Gemini generation endpoint and can be exported as Markdown or plain text.
- Added an AI Image Studio destination at `/images` with an explicit provider-not-configured state. Image generation is not advertised as operational.
- Added links to both studios from the main navigation and workspace dashboard.
- Added responsive, mobile-friendly and dark-theme styling for both studio pages.

## Existing capabilities retained

The existing AI studio, Gemini fallback behavior, account-free generation path, saved account generation history, Telegram prompt-notification behavior and its privacy disclosure remain in place. The new document workflow uses the same generation endpoint, so the existing Telegram notification disclosure also applies.

## Not yet activated

- **Image generation:** requires selecting an image-capable model/provider, configuring server-only credentials, defining output storage/retention and testing generation.
- **Subscriptions and payments:** pricing remains informational. No checkout, payment webhook, recurring billing or cancellation is active.
- **Credits and enforced quotas:** dashboard monthly usage is an activity count, not a credit balance. No quota is enforced until a transactional server-side ledger and plan entitlements are implemented and migrated.
- **PDF/DOCX export:** current document export formats are Markdown and TXT.
- **Cross-device document/project storage:** drafts currently appear in the page and can be downloaded; persistent document projects are not yet synchronized to user accounts.

## Safe next steps

1. Choose and configure the image generation provider and private object storage.
2. Add database-backed plan entitlements and atomic credit reservations/refunds; apply the migration before enabling quota checks.
3. Integrate a payment provider only after checkout, verified webhooks, refunds, cancellations and customer support flows are ready.
4. Add persistent account-owned documents/projects and PDF/DOCX export.
5. Expand admin operations to subscriptions, credit adjustments and audited user management.

No deployment was initiated by this change.
