import { NextResponse } from 'next/server';\nimport { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { getCurrentUser } from '@/lib/server-auth';

export const runtime = 'nodejs';

function database() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Cloud chat storage is not configured.');
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ conversations: [], signedIn: false });
    const { data, error } = await database().from('cloud_chat_sessions')
      .select('id,title,messages,updated_at')
      .eq('user_id', user.id).order('updated_at', { ascending: false }).limit(30);
    if (error) throw error;
    const conversations = (data || []).map(row => ({
      id: row.id, title: row.title, messages: row.messages,
      updatedAt: row.updated_at
    }));
    return NextResponse.json({ conversations, signedIn: true });
  } catch (error) {
    console.error('Trading conversation load failed:', error);
    return NextResponse.json({ conversations: [], signedIn: false, cloudError: true });
  }
}

export async function POST(request: Request) {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ saved: false, signedIn: false }, { status: 401 });
    const body = await request.json().catch(() => null);
    if (!body || typeof body.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(body.id) ||
        !Array.isArray(body.messages) || body.messages.length > 40) {
      return NextResponse.json({ error: 'Invalid conversation.' }, { status: 400 });
    }
    const messages = body.messages.filter((message: any) =>
      (message?.role === 'user' || message?.role === 'assistant') &&
      typeof message.content === 'string' && message.content.length <= 12000
    ).slice(-40).map((message: any) => ({
      id: typeof message.id === 'string' ? message.id.slice(0, 64) : randomUUID(),
      role: message.role, content: message.content, createdAt: message.createdAt || new Date().toISOString(),
      ...(Array.isArray(message.flow) ? { flow: message.flow.slice(0, 6) } : {}),
      ...(message.quote && typeof message.quote === 'object' ? { quote: message.quote } : {})
    }));
    const db = database();
    const existing = await db.from('cloud_chat_sessions').select('id')
      .eq('id', body.id).eq('user_id', user.id).maybeSingle();
    if (existing.error) throw existing.error;
    const values = {
      id: body.id, user_id: user.id,
      title: typeof body.title === 'string' ? body.title.slice(0, 80) : 'Trading conversation',
      messages, updated_at: new Date().toISOString()
    };
    const result = existing.data
      ? await db.from('cloud_chat_sessions').update(values).eq('id', body.id).eq('user_id', user.id)
      : await db.from('cloud_chat_sessions').insert(values);
    if (result.error) throw result.error;
    return NextResponse.json({ saved: true });
  } catch (error) {
    console.error('Trading conversation save failed:', error);
    return NextResponse.json({ saved: false, error: 'Could not sync this conversation to your account.' }, { status: 503 });
  }
}

export async function DELETE(request: Request) {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ deleted: false }, { status: 401 });
    const id = new URL(request.url).searchParams.get('id') || '';
    if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'Invalid conversation ID.' }, { status: 400 });
    const { error } = await database().from('cloud_chat_sessions').delete().eq('id', id).eq('user_id', user.id);
    if (error) throw error;
    return NextResponse.json({ deleted: true });
  } catch (error) {
    console.error('Trading conversation delete failed:', error);
    return NextResponse.json({ deleted: false }, { status: 503 });
  }
}
