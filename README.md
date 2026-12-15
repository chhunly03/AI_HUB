# AI_HUB — SparkTools AI

A Next.js website with six AI utilities powered by Google's Gemini Interactions API.

## Local setup

1. Install Node.js (LTS).
2. Run `npm install`.
3. Copy `.env.example` to `.env.local`.
4. Set `GEMINI_API_KEY` to your Google AI Studio API key.
5. Run `npm run dev` and open http://localhost:3000.

## Gemini configuration

The server route uses Google's Interactions API and defaults to `gemini-3.5-flash-lite`. Override it with `GEMINI_MODEL` if needed. Keep `.env.local` private; it is excluded by .gitignore.

## Deploy to Vercel

Import this repository into Vercel and add `GEMINI_API_KEY` and `GEMINI_MODEL` under Project Settings → Environment Variables.
