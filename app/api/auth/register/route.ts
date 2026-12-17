import { NextResponse } from 'next/server';
import { registerWithPassword } from '@/lib/server-auth';

export const runtime = 'nodejs';

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null);
    const email = typeof body?.email === 'string' ? body.email.trim() : '';
    const password = typeof body?.password === 'string' ? body.password : '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
      return NextResponse.json({ error: 'Enter a valid email address.' }, { status: 400 });
    }
    if (password.length < 10 || password.length > 128) {
      return NextResponse.json({ error: 'Use a password between 10 and 128 characters.' }, { status: 400 });
    }
    const user = await registerWithPassword(email, password);
    return NextResponse.json({ user });
  } catch (error) {
    const dbError = error as { code?: string; message?: string };
    const message = error instanceof Error ? error.message : 'Could not create your account.';
    // Give a clear setup instruction when the custom-auth SQL has not been run.
    if (dbError?.code === 'PGRST205' || dbError?.code === '42P01') {
      console.error('Custom auth tables are missing. Run supabase/custom_auth.sql in the Supabase SQL Editor.');
      return NextResponse.json({ error: 'Database setup is incomplete. Open the Supabase SQL Editor and run the supabase/custom_auth.sql file from this GitHub repository, then try again.' }, { status: 503 });
    }
    const status = message.includes('already exists') ? 409 : message.includes('not configured') ? 503 : 500;
    console.error('Registration error:', error);
    return NextResponse.json({ error: status === 500 ? 'Could not create your account. Please try again.' : message }, { status });
  }
}
