import { NextResponse } from 'next/server';
import { getCurrentUser, getGenerationHistoryForCurrentUser } from '@/lib/server-auth';

export const runtime = 'nodejs';

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: 'Please sign in to view your history.' }, { status: 401 });
    const generations = await getGenerationHistoryForCurrentUser();
    return NextResponse.json({ generations });
  } catch (error) {
    console.error('Account history error:', error);
    return NextResponse.json({ error: 'Could not load your generation history.' }, { status: 500 });
  }
}
