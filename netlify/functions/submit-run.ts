import type { Config, Context } from '@netlify/functions';
import { json, readJson, respond, requireMethod } from './_lib/http';
import { requireUser } from './_lib/auth';
import { setup } from './_lib/wire';
import { submitRun } from './_lib/handlers';

export default (req: Request, context: Context) => respond(async () => {
  requireMethod(req, 'POST');
  const { deps, getUser } = setup(context);
  const user = await requireUser(req, getUser);
  return json(await submitRun(deps, user, await readJson(req)));
});

export const config: Config = { path: '/api/submit-run', rateLimit: { windowLimit: 30, windowSize: 60, aggregateBy: ['ip', 'domain'] } };
