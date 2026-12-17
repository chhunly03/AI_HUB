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
    const message = error instanceof Error ? error.message : 'Could not create your account.';
    const status = message.includes('already exists') ? 409 : message.includes('not configured') ? 503 : 500;
    console.error('Registration error:', error);
    return NextResponse.json({ error: status === 500 ? 'Could not create your account. Please try again.' : message }, { status });
  }
}
