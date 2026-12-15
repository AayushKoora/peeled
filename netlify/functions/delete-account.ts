import type { Config, Context } from '@netlify/functions';
import { HttpError, json, respond, requireMethod } from './_lib/http';
import { requireUser } from './_lib/auth';
import { setup } from './_lib/wire';

// Deleting the auth user cascades to the profile, runs, streak and public scores (§7.6).
export default (req: Request, context: Context) => respond(async () => {
  requireMethod(req, 'POST');
  const { admin, getUser } = setup(context);
  const user = await requireUser(req, getUser);
  const { error } = await admin.auth.admin.deleteUser(user.id);
  if (error) { console.error('deleteUser', error.message); throw new HttpError(500, 'delete_failed'); }
  return json({ deleted: true });
});

export const config: Config = { path: '/api/delete-account', rateLimit: { windowLimit: 3, windowSize: 60, aggregateBy: ['ip', 'domain'] } };
