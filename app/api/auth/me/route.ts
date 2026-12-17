import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/server-auth';

export const runtime = 'nodejs';

export async function GET() {
  try {
    return NextResponse.json({ user: await getCurrentUser() });
  } catch (error) {
    console.error('Session lookup error:', error);
    return NextResponse.json({ user: null });
  }
}
