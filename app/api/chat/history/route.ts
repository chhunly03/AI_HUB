import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { getCurrentUser } from '@/lib/server-auth';

export const runtime = 'nodejs';

function database() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Cloud chat storage is not configured.');
  return createClient(url.replace(/\/$/, ''), key, { auth: { persistSession: false, autoRefreshToken: false } });
}

function validMessages(value: unknown) {
  if (!Array.isArray(value) || value.length > 80) return false;
  return value.every(item =>
    item && typeof item === 'object' &&
    (item.role === 'user' || item.role === 'assistant') &&
    typeof item.content === 'string' &&
    item.content.length > 0 && item.content.length <= 12000
  );
}

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: 'Sign in to sync chats across devices.' }, { status: 401 });
    const { data, error } = await database().from('cloud_chat_sessions')
      .select('id,title,messages,updated_at')
      .eq('user_id', user.id)
      .order('updated_at', { ascending: false })
      .limit(50);
    if (error) throw error;
    return NextResponse.json({ chats: data ?? [] });
  } catch (error) {
    console.error('Cloud chat history load failed:', error);
    return NextResponse.json({ error: 'Cloud chat history is not ready. Apply the cloud chat migration in Supabase.' }, { status: 503 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: 'Sign in to sync chats across devices.' }, { status: 401 });
    const body = await request.json().catch(() => null) as null | { id?: string; messages?: unknown };
    if (!body || !body.id || !/^[0-9a-f-]{36}$/i.test(body.id) || !validMessages(body.messages)) {
      return NextResponse.json({ error: 'Provide a valid chat ID and up to 80 valid messages.' }, { status: 400 });
    }
    const messages = body.messages as { role: 'user' | 'assistant'; content: string }[];
    const title = (messages.find(message => message.role === 'user')?.content || 'New conversation').slice(0, 80);
    const db = database();
    const existing = await db.from('cloud_chat_sessions').select('id').eq('id', body.id).eq('user_id', user.id).maybeSingle();
    if (existing.error) throw existing.error;
    const record = { title, messages, updated_at: new Date().toISOString() };
    const saved = existing.data
      ? await db.from('cloud_chat_sessions').update(record).eq('id', body.id).eq('user_id', user.id).select('id,title,updated_at').single()
      : await db.from('cloud_chat_sessions').insert({ id: body.id, user_id: user.id, ...record }).select('id,title,updated_at').single();
    if (saved.error) throw saved.error;
    return NextResponse.json({ chat: saved.data });
  } catch (error) {
    console.error('Cloud chat save failed:', error);
    return NextResponse.json({ error: 'Could not save this conversation to the cloud.' }, { status: 503 });
  }
}

export async function DELETE(request: Request) {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: 'Please sign in.' }, { status: 401 });
    const id = new URL(request.url).searchParams.get('id') || '';
    if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'A valid chat ID is required.' }, { status: 400 });
    const { error } = await database().from('cloud_chat_sessions').delete().eq('id', id).eq('user_id', user.id);
    if (error) throw error;
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Cloud chat delete failed:', error);
    return NextResponse.json({ error: 'Could not delete this cloud conversation.' }, { status: 503 });
  }
}
