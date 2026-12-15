# AI_HUB

SparkTools AI — a Next.js website with Gemini-powered AI utilities.

## Local setup

1. Run `npm install`.
2. Copy `.env.example` to `.env.local`.
3. Set `GEMINI_API_KEY` to your Google AI Studio API key.
4. Run `npm run dev` and open http://localhost:3000.

## Gemini

The application uses Google's Gemini Interactions API with `gemini-3.5-flash-lite` by default. You can override the model using `GEMINI_MODEL`. Keep `.env.local` private and never commit API keys.

## Vercel

Import this repository into Vercel and add `GEMINI_API_KEY` and `GEMINI_MODEL` under Project Settings → Environment Variables.
