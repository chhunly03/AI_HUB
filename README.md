# AI_HUB — SparkTools AI

SparkTools AI is a Next.js application offering an AI workspace with AI Chat, AI Writer, Email Generator, Text Summarizer, Translator, Business Name Ideas, Social Media Assistant, Code Assistant, Grammar & Rewrite, Study Tutor, and Business Planner. It also includes an AI Document Studio, PDF Assistant, AI Image Studio, prompt library, and a signed-in user dashboard.

## Current visitor experience

- The homepage and text-generation tools do not require an account.
- The AI chat supports local history for guests and Supabase cloud-synced history for signed-in users, text/Markdown/CSV attachments, and browser voice dictation (English and Khmer where supported by the browser).
- Image Studio supports text-to-image generation and AI image editing for PNG, JPEG and WebP uploads.
- Document Assistant analyzes PDF, Word (.docx), TXT, Markdown and CSV files (up to 8 MB).
- Document Studio exports generated drafts as TXT, Markdown and HTML.
- The admin dashboard reports account growth, AI generations, daily activity, plan distribution, active paid accounts and remaining credits.
- Signed-in users can browse saved generations, search their library, organize items into folders, mark favorites, and export results.
- The prompt library includes writing, business, learning, social media, development, and productivity templates.
- Visitors can submit prompts through `/api/generate`.
- The server uses Google Gemini and applies a best-effort per-instance limit of five requests per 24-hour window per IP.
- When Telegram is configured, submitted prompt text and selected tool are sent to the site administrator. The homepage discloses this before submission. Visitors should not submit passwords, payment details, or sensitive personal information.
- Monthly payment receipts can be submitted without an account at `/subscribe`. They are manually reviewed; guest submissions do not automatically create an account or subscription entitlement.

## Required environment variables

Configure these in Vercel Project Settings → Environment Variables:

- `GEMINI_API_KEY`: Google Gemini API key (required for generation).
- `GEMINI_MODEL`: optional model override.
- `TELEGRAM_TOKEN`: Telegram bot token (used for prompt and payment notifications).
- `TELEGRAM_CHAT_ID`: Telegram destination chat.
- `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`: required for payment receipt storage and review.
- `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`: required for Supabase Auth when using the admin dashboard.
- `ADMIN_EMAILS`: comma-separated email allowlist for the `/admin` analytics and billing-management pages.
- `ADMIN_USER_ID`: legacy Supabase Auth UUID allowed to review payment receipts on the website.
- `TELEGRAM_WEBHOOK_SECRET`: secret configured on the Telegram webhook.
- `TELEGRAM_ADMIN_USER_ID`: numeric Telegram user ID authorized to approve/reject payment receipts.
- `PAYMENT_CONFIRM_SECRET`: optional legacy payment-confirm endpoint secret.

Never expose service-role keys, bot tokens, or Gemini keys in browser code or commit them to Git.

## Supabase payment setup

The payment-review API expects the `payment_reviews` table, the `payment-receipts` storage bucket, and the `review_payment` RPC function. Run `supabase/payment_reviews.sql` first, then run `supabase/guest-payments.sql` in the Supabase SQL Editor. The second migration is required: it makes `user_id` nullable for guest receipts and updates the review function so guest receipts can be approved/rejected without creating a user subscription. Keep the receipt bucket private; the admin API issues short-lived signed URLs.

Payment receipts require manual verification against the actual bank transaction. A screenshot alone is not proof of payment. Guest payments have no linked user account and do not automatically activate Premium.

## Telegram webhook

Configure Telegram's webhook to:

`https://YOUR_PRODUCTION_DOMAIN/api/telegram/webhook`

Use Telegram's `setWebhook` method and provide the same value configured as `TELEGRAM_WEBHOOK_SECRET` via Telegram's `secret_token` parameter. The configured admin Telegram user ID must be the personal numeric user ID, not the group chat ID.

## Deployment and alerts

The Vercel project should be connected to this repository's `main` branch. A push to `main` should create a Vercel production deployment when Vercel's deployment capacity and project settings allow it.

The GitHub Actions workflow `.github/workflows/telegram-deploy-alerts.yml` waits for a matching Vercel production deployment and sends a Telegram message after it reaches `READY`. It requires these GitHub Actions repository secrets (separate from Vercel environment variables):

- `VERCEL_TOKEN`
- `TELEGRAM_TOKEN`
- `TELEGRAM_CHAT_ID`

## Development and checks

- Node.js 22 or newer.
- `npm install`
- `npm run dev`
- `npm run typecheck`
- `npm run build`
- `npm run test:e2e`

The health endpoint is `GET /api/health`. Its `ready` field indicates whether the Gemini API key is configured; it does not prove every integration or payment service is healthy.

## Operational limitations

The public AI quota is stored in memory per server instance and is not a globally consistent rate limit across serverless instances. Production-scale abuse protection requires a shared rate-limit store. Payment review and receipt storage require the Supabase migration and environment variables above. A successful GitHub Actions run is not itself proof that Vercel has deployed the commit; verify the production deployment SHA in Vercel.

### AI provider troubleshooting

After adding or changing `GEMINI_API_KEY` in Vercel, a new production deployment is required before the running functions can read it. Verify `GET /api/health` on the production domain: `dependencies.gemini` must be `true` and `ready` must be `true`. A Vercel deployment marked `Ready` only confirms the build completed; it does not validate the Gemini credential. If the health check still reports Gemini unavailable, confirm the key is non-empty, valid, and scoped to the Production environment.

### Gemini model fallback

The generation API tries `GEMINI_MODEL` first. If Gemini returns a temporary capacity or server error (HTTP 429 or 5xx), it tries the comma-separated models in `GEMINI_FALLBACK_MODELS`. The default fallback list is `gemini-2.5-flash,gemini-2.0-flash`. Set `GEMINI_FALLBACK_MODELS` in Vercel Production only if you want to customize that order. All models must be available to the configured Gemini API key.

## User accounts and saved AI history

The account workspace at `/account` uses the project's custom password authentication stored in Supabase tables. Users can create an account, sign in, and access their own saved generations. The server validates an HTTP-only session cookie and accesses private tables with the service-role key.

Before enabling custom accounts, run `supabase/custom_auth.sql` in the Supabase SQL Editor. This creates the `app_users`, `app_sessions` and `ai_generations` tables and preserves existing account IDs where possible.

Set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` in the local `.env.local` file and in the Vercel project environment. Configure Supabase Auth email settings and the allowed redirect URLs for the local and production domains.

Generated responses are saved only for signed-in users. The current generation endpoint also sends submitted prompts to the configured Telegram administrator as disclosed in the homepage privacy notice. Do not use this feature for sensitive personal or confidential information until that data flow is redesigned.

## Cloud chat history

Run `supabase/cloud_chat_history.sql` in the Supabase SQL Editor after `supabase/custom_auth.sql`. Signed-in conversations are saved to the private `cloud_chat_sessions` table and loaded on other devices. Guests continue to use browser-local chat history. If the migration has not been applied, the chat page keeps local history and displays a cloud-sync setup notice.

## Document formats and image editing

The Document Assistant accepts PDF, DOCX, TXT, Markdown and CSV uploads up to 8 MB. Word documents are text-extracted server-side; PDF files are sent to Gemini as PDF input. The Document Studio can export TXT, Markdown and HTML. Image Studio has an Edit an image mode for PNG, JPEG and WebP uploads up to 6 MB; it uses the configured `GEMINI_IMAGE_MODEL` and the existing AI credit reservation/refund flow.

## Admin analytics

The private `/admin` page uses the `ADMIN_EMAILS` allowlist and server-side Supabase queries. Analytics include total and new accounts, total and recent AI generations, active paid accounts, remaining credits and plan distribution. It does not estimate Paddle revenue because billing revenue is not currently stored in the app's entitlement tables. Existing Paddle checkout, webhook and pricing code is separate and unchanged.


## AI Trading Analyst

The `/trading` workspace provides an AI-first educational analyst for cryptocurrency, stocks and forex. It sends the user's symbol, timeframe and question directly to the configured Gemini model. It does not call Binance, Twelve Data, or another external market-data/analysis API, and it does not require `TWELVEDATA_API_KEY`.

Because the analyst has no live market feed, it must not claim to know current prices, latest news, chart patterns or indicator values unless the user supplies that information. Users can paste current prices, chart descriptions, indicator readings or other market context into their question for a more specific analysis. The analyst explains uncertainty and distinguishes user-provided facts from interpretation.

Analysis uses the existing Gemini configuration and AI credit reservation/refund and generation-history flow. It does not connect to brokers, execute trades, guarantee returns or provide calibrated probability forecasts. Market information supplied by users should be verified independently before making decisions.
