# SparkTools AI feature implementation notes

## Added in this design-focused release

- Global light/dark theme switch. The selection is stored in the current browser.
- Conversational chat workspace using the existing Gemini text-generation route. Chat transcripts are stored in the browser's local storage; they are not yet synchronized between devices.
- Categorized prompt template library. Selecting a template opens the existing AI studio with the chosen tool and prompt prefilled.
- Dashboard favorites and folders for saved generations. These preferences are stored in the current browser, not in the account database yet.
- Plain-text export for saved generations.
- Account usage activity count for the current calendar month. This reports completed saved generations; it does not represent credits and does not enforce a quota.
- Admin overview endpoint and page. Access is checked on the server against an email allowlist.

## Required configuration for the admin page

Add the following environment variable to the server runtime (do not commit secrets):

```env
ADMIN_EMAILS=admin@example.com,another-admin@example.com
```

Use the exact email addresses of accounts that should have admin access. The admin API checks this list on every request. The admin page is at `/admin`; users who are not on the allowlist receive a 403 response.

## Still requiring a separate implementation

- AI image generation: the current application has a text-only Gemini Interactions API flow. An image-capable provider/model and its output-storage strategy must be selected and implemented before presenting image generation as available.
- Enforced credits and plan limits: the current usage display is an activity count only. Real credits need an atomic server-side quota ledger, plan entitlements, and a database migration before limits can be enforced safely.
- Cross-device chat history, favorites and folders: currently browser-local. Account-synced storage requires additional tables and authenticated APIs.
- PDF/DOCX export: the current export is plain text. Rich document exports need a document-generation implementation.
- Admin user management, billing/revenue metrics and subscription controls: the current admin view shows account and saved-generation totals only. Payment processing is not active.

## Existing behavior preserved

The existing `/api/generate` Gemini generation flow is unchanged. The Telegram prompt notification remains in place, and the chat workspace repeats the same disclosure before users send prompts. No deployment was initiated as part of this work.
