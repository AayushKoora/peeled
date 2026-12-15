// §6.3 shared auth guard: the token is verified with Supabase, not just decoded.
import { isAuthRetryableFetchError, type SupabaseClient } from '@supabase/supabase-js';
import { HttpError } from './http';

export interface AuthedUser { id: string }
export type GetUser = (token: string) => Promise<AuthedUser | null>;

export function supabaseGetUser(admin: SupabaseClient): GetUser {
  return async (token) => {
    const { data, error } = await admin.auth.getUser(token);
    // Supabase unreachable or erroring is not the player's fault: answer 503 so the client
    // retries, instead of 401, which would look like a bad session.
    if (error && (isAuthRetryableFetchError(error) || (error.status ?? 0) >= 500)) {
      console.error('auth getUser', error.message);
      throw new HttpError(503, 'auth_unavailable');
    }
    if (error || !data.user) return null;
    return { id: data.user.id };
  };
}

export async function requireUser(req: Request, getUser: GetUser): Promise<AuthedUser> {
  const token = req.headers.get('authorization')?.replace(/^Bearer /, '');
  if (!token) throw new HttpError(401, 'sign_in_required');
  const user = await getUser(token);
  if (!user) throw new HttpError(401, 'invalid_session');
  return user;
}
