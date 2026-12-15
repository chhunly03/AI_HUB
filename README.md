# AI_HUB — SparkTools AI

A Next.js website with six AI utilities powered by Google's Gemini Interactions API, plus a prepared QR subscription page.

## Local setup

1. Install Node.js (LTS).
2. Run `npm install`.
3. Copy `.env.example` to `.env.local`.
4. Set `GEMINI_API_KEY` to your Google AI Studio API key.
5. Run `npm run dev` and open http://localhost:3000.

## Gemini configuration

The server route uses Google's Interactions API and defaults to `gemini-3.5-flash-lite`. Override it with `GEMINI_MODEL` if needed. Keep `.env.local` private; it is excluded by .gitignore.

## QR subscription setup (prepared, not live)

The `/subscribe` page is prepared for a **USD $2 monthly plan**. It displays a payment QR image when `NEXT_PUBLIC_PAYMENT_QR_IMAGE_URL` is configured. Set that variable to the URL of your genuine merchant QR image in the deployment environment.

**Current limitation:** the merchant account is not yet configured. This version provides QR display and manual payment instructions only. It does not verify transactions, activate subscriptions, store payment records, or renew subscriptions automatically. Do not advertise payment as completed or grant paid access based only on a screenshot or client-side claim.

Before accepting live payments:
1. Open and activate the merchant account with the selected payment provider.
2. Obtain the official merchant QR and confirm the account's supported payment methods.
3. Configure a secure server-side payment verification flow using the provider's official API/webhooks and credentials.
4. Add a database for payment records, subscription status, customer accounts and audit history.
5. Test successful, failed, duplicate and refunded payment cases in the provider's test environment.

Never commit merchant secrets, API keys, private QR credentials or customer payment data to GitHub.

## Deploy to Vercel

Import this repository into Vercel and add `GEMINI_API_KEY`, `GEMINI_MODEL`, and (when available) `NEXT_PUBLIC_PAYMENT_QR_IMAGE_URL` under Project Settings → Environment Variables. Redeploy after changing environment variables.

## Telegram payment notifications (manual verification)

The `POST /api/admin/confirm-payment` endpoint sends a Telegram group message after an administrator has independently verified a payment. Configure these Vercel environment variables (never commit real values):
- `TELEGRAM_BOT_TOKEN`: token from BotFather for a bot added to your group with permission to send messages.
- `TELEGRAM_GROUP_CHAT_ID`: destination group chat ID.
- `PAYMENT_CONFIRM_SECRET`: long random secret used as a bearer token for this endpoint.

Example request (run only after checking the actual bank transaction):
```bash
curl -X POST https://YOUR_DOMAIN/api/admin/confirm-payment \
  -H "Authorization: Bearer YOUR_PAYMENT_CONFIRM_SECRET" \
  -H "Content-Type: application/json" \
  -d '{"transactionId":"BANK-REFERENCE","amount":"2.00","currency":"USD","customer":"Customer"}'
```

This endpoint does not verify bank payments or activate customer subscriptions. It sends a notification only after the caller, such as an administrator, has verified the transaction. Do not expose the confirmation secret in browser code or share it with customers. Automatic confirmation requires a supported merchant API/webhook and signature verification.


## Telegram receipt review buttons

Customers can submit a JPG/PNG/WEBP receipt image at `/subscribe`. The server forwards it to the configured Telegram group with Approve and Reject buttons. Only the configured `TELEGRAM_ADMIN_USER_ID` can press those buttons, and the webhook requires `TELEGRAM_WEBHOOK_SECRET`.

Set these Vercel secrets: `TELEGRAM_TOKEN` (a newly rotated BotFather token), `TELEGRAM_CHAT_ID`, `TELEGRAM_ADMIN_USER_ID` (your numeric personal Telegram user ID), and `TELEGRAM_WEBHOOK_SECRET` (random secret). Configure the bot webhook to `https://YOUR_DOMAIN/api/telegram/webhook` with the same secret_token using Telegram's setWebhook API.

Approve/Reject only marks the receipt review message. It does not independently verify the bank transfer or grant account access. Check the transaction in your banking app first. Automatic payment verification and subscription entitlements require a merchant API and persistent user/payment database.
