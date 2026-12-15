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
