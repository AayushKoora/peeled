// Browser Supabase client: publishable key only. It can sign in and read what RLS allows;
// every write to game data goes through /api/* (§2).
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { CONFIG, HAS_SERVER } from './config';

let client: SupabaseClient | null = null;

export function supabase(): SupabaseClient {
  if (!HAS_SERVER) throw new Error('no server configured');
  client ??= createClient(CONFIG.supabaseUrl, CONFIG.supabaseKey, {
    auth: { persistSession: true, autoRefreshToken: true, // true: Supabase's stock email (no custom SMTP yet) signs in with a plain link that lands
    // here with the session in the URL. Our own template uses /auth/confirm instead (§12.1).
    detectSessionInUrl: true, storageKey: 'peeled-auth' },
  });
  return client;
}

export async function accessToken(): Promise<string | null> {
  if (!HAS_SERVER) return null;
  const { data } = await supabase().auth.getSession();
  return data.session?.access_token ?? null;
}
