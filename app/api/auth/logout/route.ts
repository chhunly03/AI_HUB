import { NextResponse } from 'next/server';
import { destroyCurrentSession } from '@/lib/server-auth';

export const runtime = 'nodejs';

export async function POST() {
  try {
    await destroyCurrentSession();
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Logout error:', error);
    return NextResponse.json({ error: 'Could not sign out. Please try again.' }, { status: 500 });
  }
}
