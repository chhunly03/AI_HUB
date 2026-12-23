import 'server-only';

import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';

function deriveScrypt(password: string, salt: Buffer, keyLength: number, options: { N: number; r: number; p: number; maxmem: number }): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCallback(password, salt, keyLength, options, (error, derivedKey) => {
      if (error) reject(error);
      else resolve(derivedKey as Buffer);
    });
  });
}
const COOKIE_NAME = 'sparktools_session';
const SESSION_DAYS = 30;

let db: SupabaseClient | undefined;

function getDb() {
  const configuredUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!configuredUrl || !key) {
    throw new Error('Server auth is not configured. Set SUPABASE_URL to the Supabase Project URL and SUPABASE_SERVICE_ROLE_KEY to its server-side secret.');
  }

  // Supabase expects the project root URL, not a REST/Auth endpoint URL.
  // Normalize common copy/paste mistakes such as appending /rest/v1.
  let url: string;
  try {
    const parsed = new URL(configuredUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.hostname !== 'localhost') {
      throw new Error('Use the HTTPS Supabase Project URL.');
    }
    parsed.pathname = parsed.pathname.replace(/\/(rest\/v1|auth\/v1|storage\/v1)\/?$/, '').replace(/\/$/, '');
    parsed.search = '';
    parsed.hash = '';
    url = parsed.toString().replace(/\/$/, '');
    if (!parsed.hostname.endsWith('.supabase.co') && parsed.hostname !== 'localhost') {
      throw new Error('SUPABASE_URL must be the Supabase Project URL, for example https://your-project.supabase.co.');
    }
  } catch (error) {
    throw new Error(error instanceof Error ? error.message : 'SUPABASE_URL is invalid.');
  }

  if (!db) db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  return db;
}

function hashToken(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const derived = await deriveScrypt(password, salt, 64, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }) as Buffer;
  return `scrypt:${salt.toString('hex')}:${derived.toString('hex')}`;
}

async function verifyPassword(password: string, encoded: string) {
  const [scheme, saltHex, hashHex] = encoded.split(':');
  if (scheme !== 'scrypt' || !saltHex || !hashHex) return false;
  try {
    const expected = Buffer.from(hashHex, 'hex');
    const actual = await deriveScrypt(password, Buffer.from(saltHex, 'hex'), expected.length, {
      N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024
    }) as Buffer;
    return expected.length === actual.length && timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

async function createSession(userId: string) {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const { error } = await getDb().from('app_sessions').insert({
    user_id: userId, token_hash: hashToken(token), expires_at: expiresAt
  });
  if (error) throw error;
  const jar = await cookies();
  jar.set(COOKIE_NAME, token, {
    httpOnly: true, secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax', path: '/', expires: new Date(expiresAt)
  });
}

export async function registerWithPassword(emailInput: string, password: string) {
  const email = emailInput.trim().toLowerCase();
  const passwordHash = await hashPassword(password);
  const { data, error } = await getDb().from('app_users')
    .insert({ email, password_hash: passwordHash })
    .select('id,email')
    .single();
  if (error) {
    if (error.code === '23505') throw new Error('An account with this email already exists.');
    throw error;
  }
  await createSession(data.id);
  return { id: data.id, email: data.email };
}

export async function loginWithPassword(emailInput: string, password: string) {
  const email = emailInput.trim().toLowerCase();
  const { data, error } = await getDb().from('app_users')
    .select('id,email,password_hash')
    .eq('email', email)
    .maybeSingle();
  if (error) throw error;
  if (!data?.password_hash || !(await verifyPassword(password, data.password_hash))) {
    throw new Error('Email or password is incorrect.');
  }
  await createSession(data.id);
  return { id: data.id, email: data.email };
}

export async function getCurrentUser() {
  const jar = await cookies();
  const token = jar.get(COOKIE_NAME)?.value;
  if (!token) return null;
  const { data, error } = await getDb().from('app_sessions')
    .select('user_id,expires_at,app_users(id,email)')
    .eq('token_hash', hashToken(token))
    .gt('expires_at', new Date().toISOString())
    .maybeSingle();
  if (error || !data) return null;
  const user = Array.isArray(data.app_users) ? data.app_users[0] : data.app_users;
  if (!user) return null;
  return { id: user.id as string, email: user.email as string };
}

export async function destroyCurrentSession() {
  const jar = await cookies();
  const token = jar.get(COOKIE_NAME)?.value;
  if (token) {
    await getDb().from('app_sessions').delete().eq('token_hash', hashToken(token));
  }
  jar.set(COOKIE_NAME, '', { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', maxAge: 0 });
}

export async function saveGenerationForCurrentUser(tool: string, prompt: string, result: string) {
  const user = await getCurrentUser();
  if (!user) return;
  const { error } = await getDb().from('ai_generations').insert({
    user_id: user.id, tool, prompt, result: result.slice(0, 30000)
  });
  if (error) console.error('Could not save generation history:', error);
}


export async function getGenerationHistoryForCurrentUser() {
  const user = await getCurrentUser();
  if (!user) return [];
  const { data, error } = await getDb().from('ai_generations')
    .select('id,tool,prompt,result,created_at')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false })
    .limit(50);
  if (error) throw error;
  return data ?? [];
}
