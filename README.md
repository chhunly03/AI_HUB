# AI_HUB — SparkTools AI

SparkTools AI is a Next.js 16.5.1 application with React 19, six AI utilities, Supabase accounts, a $2/month KHQR subscription flow, and administrator-reviewed payments.

## Existing customer experience

- Create an account or sign in with Supabase Auth.
- Use six tools: AI Chat, AI Writer, Email Generator, Text Summarizer, Translator, and Business Name Ideas.
- Free accounts receive up to five AI requests per UTC day.
- Premium costs USD $2 for 30 days after an administrator confirms the bank transfer.
- Customers submit a bank transaction reference and a receipt image (up to 3 MB) at `/subscribe`.
- The server sends the receipt to the configured Telegram chat with review buttons.
- An administrator can approve or reject a payment through Telegram or the website at `/admin/payments`.
- A successful approval updates the user's subscription in the database. A screenshot alone is not automatic proof of payment; check the actual bank transaction first.

## Required services

This project requires:
1. A Supabase project for authentication, payment records, subscription entitlements, and daily AI usage.
2. A Google Gemini API key for AI generation.
3. A Telegram bot and destination chat for payment receipt review.
4. A Vercel project connected to this GitHub repository for hosting (Node.js 22 or newer).

## First-time setup

### 1. Configure Supabase

In the Supabase SQL Editor, run the complete script at `supabase/payment_reviews.sql`.

In Vercel Project Settings → Environment Variables, configure:

- `SUPABASE_URL`: your Supabase project URL.
- `SUPABASE_SERVICE_ROLE_KEY`: server-only service-role key. Never expose this in browser code.
- `NEXT_PUBLIC_SUPABASE_URL`: the same Supabase project URL.
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`: the Supabase publishable/anon key.
- `ADMIN_USER_ID`: the UUID of the administrator's Supabase Auth user. This controls access to the website payment-review dashboard.

The admin must first create a normal account on the website. Copy that user's UUID from Supabase Authentication → Users, then set it as `ADMIN_USER_ID`.

### 2. Configure Gemini

Set:
- `GEMINI_API_KEY`: an API key from Google AI Studio.
- `GEMINI_MODEL`: optional model override. The application default is `gemini-3.5-flash-lite`.

The server checks the Gemini key before consuming a free daily request. Keep this key server-side; do not prefix it with `NEXT_PUBLIC_`.

### 3. Configure Telegram payment reviews

Set these Vercel variables:
- `TELEGRAM_TOKEN`: a newly generated bot token from BotFather.
- `TELEGRAM_CHAT_ID`: the private admin chat ID or the admin group chat ID receiving receipts.
- `TELEGRAM_WEBHOOK_SECRET`: a long random secret used to authenticate Telegram webhook requests.

Configure the bot webhook to:
`https://YOUR_DOMAIN/api/telegram/webhook`

Use Telegram's official `setWebhook` method and pass the same value as `secret_token`. For a group destination, only group administrators can use the review buttons. For a private destination, the private chat owner must match the configured chat ID.

**Credential safety:** never commit bot tokens, Supabase service-role keys, or Gemini API keys. A token previously shared publicly must be revoked in BotFather and replaced with a new token before enabling the bot.

### 4. Confirm the KHQR payment details

The current subscription page contains the existing KHQR payload in `app/subscribe/page.tsx`. Confirm the recipient name, bank/account details, and expected amount in a banking app before accepting customer payments. The current system is manual-review based; it does not have a merchant payment API or automatic bank verification.

### 5. Deploy

Push changes to the connected `main` branch. Vercel should build the production deployment when deployment capacity is available. Redeploy after changing environment variables.

## GitHub production deployment alert

The workflow `.github/workflows/telegram-deploy-alerts.yml` sends one Telegram message for a successful GitHub Production deployment-status event. Configure these GitHub repository Actions secrets separately from Vercel environment variables:

- `TELEGRAM_TOKEN`
- `TELEGRAM_CHAT_ID`

The workflow is not a payment webhook and does not send alerts for ordinary pushes or failed deployment events.

## Local development

1. Install a supported Node.js LTS release.
2. Run `npm install`.
3. Copy `.env.example` to `.env.local` and fill in the required values.
4. Run `npm run dev` and open `http://localhost:3000`.

Do not commit `.env.local`. The `.gitignore` excludes local environment files.

## Health and automated checks

- `GET /api/health` provides a lightweight application health response and deployed commit identifier.
- GitHub Actions runs TypeScript validation and a production Next.js build on pushes to `main` and on pull requests.
- The project uses the supported Next.js 16 line rather than the unsupported Next.js 14 line.

## Production checklist

Before publicly accepting subscriptions, verify all of the following:

- [ ] Supabase SQL migration ran successfully.
- [ ] Supabase Auth sign-up/sign-in works.
- [ ] Admin's Supabase UUID is configured in `ADMIN_USER_ID`.
- [ ] Gemini API key is configured and an AI request succeeds.
- [ ] Telegram token is rotated and stored securely.
- [ ] Telegram webhook is configured with the matching secret.
- [ ] Receipt submission reaches the intended admin chat.
- [ ] Website and Telegram approvals both update the same subscription.
- [ ] Expired Premium access returns to the free plan.
- [ ] The bank transfer is verified independently before approval.
- [ ] Production deployment completed and smoke tests passed.

This project is prepared for incremental scaling, not yet certified for 100 million users. Reaching that scale requires load testing, capacity planning, monitoring, abuse protection, database/index tuning, backups, and operational support.
\n\nPayment review security: configure `TELEGRAM_ADMIN_USER_ID` with the owner's personal numeric Telegram user ID. Only that account can approve/reject, including when receipts are posted in a group. Never use the group chat ID as the admin user ID.\n