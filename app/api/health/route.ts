import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const dependencies = {
    supabase: Boolean(
      process.env.SUPABASE_URL &&
      process.env.SUPABASE_SERVICE_ROLE_KEY &&
      process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    ),
    gemini: Boolean(process.env.GEMINI_API_KEY),
    orchestration: Boolean(process.env.FUTURE_ZONES_AI_URL && process.env.ORCHESTRATION_API_KEY)
  };
  const ready = dependencies.gemini;

  return NextResponse.json(
    {
      status: 'ok',
      ready,
      service: 'sparktools-ai',
      dependencies,
      timestamp: new Date().toISOString(),
      commit: process.env.VERCEL_GIT_COMMIT_SHA || null
    },
    {
      status: 200,
      headers: {
        'Cache-Control': 'no-store, max-age=0',
        'X-Content-Type-Options': 'nosniff'
      }
    }
  );
}
