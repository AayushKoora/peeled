// Netlify wiring: picks the project from the deploy context and builds the handlers' deps.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Context } from '@netlify/functions';
import { prefixFor, projectEnv, type ProjectEnv } from './env';
import { supabaseDb } from './db';
import { supabaseGetUser, type GetUser } from './auth';
import type { Deps } from './handlers';

const clients = new Map<string, SupabaseClient>();

export function adminFor(env: ProjectEnv): SupabaseClient {
  let c = clients.get(env.name);
  if (!c) {
    c = createClient(env.supabaseUrl, env.secretKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
    clients.set(env.name, c);
  }
  return c;
}

export function setup(context: Context): { deps: Deps; getUser: GetUser; admin: SupabaseClient; env: ProjectEnv } {
  const env = projectEnv(prefixFor(context.deploy?.context));
  const admin = adminFor(env);
  return {
    env, admin,
    getUser: supabaseGetUser(admin),
    deps: {
      db: supabaseDb(admin),
      dailySecret: env.dailySecret,
      now: () => Date.now(),
      randomSeed: () => crypto.getRandomValues(new Uint32Array(1))[0],
    },
  };
}
