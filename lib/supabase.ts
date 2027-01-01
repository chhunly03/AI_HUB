import 'server-only';

import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let adminClient: SupabaseClient | undefined;

/**
 * Create the server-only Supabase client used by privileged API routes.
 * The service-role key must never be exposed to browser code.
 */
export function createSupabaseAdminClient(
  projectUrl: string,
  serviceRoleKey: string,
): SupabaseClient {
  const url = projectUrl.trim();
  const key = serviceRoleKey.trim();

  if (!url || !key) {
    throw new Error('Supabase admin client requires a project URL and service-role key.');
  }

  if (!adminClient) {
    adminClient = createClient(url, key, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
  }

  return adminClient;
}
