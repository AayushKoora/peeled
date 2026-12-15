import type { Config, Context } from '@netlify/functions';
import { json, readJson, respond, requireMethod } from './_lib/http';
import { requireUser } from './_lib/auth';
import { setup } from './_lib/wire';
import { importGuest } from './_lib/handlers';

// Up to 200 runs with key logs (~1.5 KB each) won't fit the usual 64 KB cap, so this one allows 1 MB.
const MAX_IMPORT_BYTES = 1024 * 1024;

export default (req: Request, context: Context) => respond(async () => {
  requireMethod(req, 'POST');
  const { deps, getUser } = setup(context);
  const user = await requireUser(req, getUser);
  return json(await importGuest(deps, user, await readJson(req, MAX_IMPORT_BYTES)));
});

export const config: Config = { path: '/api/import-guest', rateLimit: { windowLimit: 3, windowSize: 60, aggregateBy: ['ip', 'domain'] } };
