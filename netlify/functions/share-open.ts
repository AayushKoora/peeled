import type { Config, Context } from '@netlify/functions';
import { json, readJson, respond, requireMethod } from './_lib/http';
import { setup } from './_lib/wire';
import { shareOpen } from './_lib/handlers';

export default (req: Request, context: Context) => respond(async () => {
  requireMethod(req, 'POST');
  return json(await shareOpen(setup(context).deps, await readJson(req, 1024)));
});

export const config: Config = { path: '/api/share-open', rateLimit: { windowLimit: 10, windowSize: 60, aggregateBy: ['ip', 'domain'] } };
