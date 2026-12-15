// Scheduled (§7.8): keeps both free Supabase projects awake and expires stale runs on prod.
// Scheduled functions only run on the production deploy.
import type { Config } from '@netlify/functions';
import { projectEnv } from './_lib/env';
import { adminFor } from './_lib/wire';
import { supabaseDb } from './_lib/db';

export default async () => {
  for (const prefix of ['PROD', 'DEV'] as const) {
    try {
      const db = supabaseDb(adminFor(projectEnv(prefix)));
      await db.ping();
      if (prefix === 'PROD') console.log('expired stale runs:', await db.expireStaleRuns());
      console.log(`${prefix} ping ok`);
    } catch (e) {
      console.error(`${prefix} maintenance failed`, e);
    }
  }
};

export const config: Config = { schedule: '0 9 */2 * *' };
