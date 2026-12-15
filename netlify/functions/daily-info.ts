import type { Config, Context } from '@netlify/functions';
import { json, respond, requireMethod } from './_lib/http';
import { setup } from './_lib/wire';
import { dailyInfo } from './_lib/handlers';

export default (req: Request, context: Context) => respond(async () => {
  requireMethod(req, 'GET');
  return json(dailyInfo(setup(context).deps), { headers: { 'cache-control': 'public, max-age=60' } });
});

export const config: Config = { path: '/api/daily-info', rateLimit: { windowLimit: 60, windowSize: 60, aggregateBy: ['ip', 'domain'] } };
