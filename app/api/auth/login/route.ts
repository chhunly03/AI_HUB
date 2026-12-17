import { NextResponse } from 'next/server';
import { loginWithPassword } from '@/lib/server-auth';

export const runtime = 'nodejs';

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null);
    const email = typeof body?.email === 'string' ? body.email.trim() : '';
    const password = typeof body?.password === 'string' ? body.password : '';
    if (!email || !password || email.length > 254 || password.length > 128) {
      return NextResponse.json({ error: 'Enter your email and password.' }, { status: 400 });
    }
    const user = await loginWithPassword(email, password);
    return NextResponse.json({ user });
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    const status = message.includes('not configured') ? 503 : 401;
    if (status === 503) console.error('Login configuration error:', error);
    return NextResponse.json({ error: status === 503 ? message : 'Email or password is incorrect.' }, { status });
  }
}
