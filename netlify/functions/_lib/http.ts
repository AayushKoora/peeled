// Small HTTP helpers. Errors go out as { error: '<short_code>' }, never stack traces or SQL (§6.3).
export class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  readonly extra: Record<string, unknown>;
  constructor(status: number, code: string, extra: Record<string, unknown> = {}) {
    super(code);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

export function json(body: unknown, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers);
  headers.set('content-type', 'application/json; charset=utf-8');
  if (!headers.has('cache-control')) headers.set('cache-control', 'no-store');
  return new Response(JSON.stringify(body), { ...init, headers });
}

export const DEFAULT_MAX_BODY = 64 * 1024;

/** Reads a JSON body, rejecting anything over maxBytes before parsing. */
export async function readJson(req: Request, maxBytes = DEFAULT_MAX_BODY): Promise<unknown> {
  const declared = Number(req.headers.get('content-length') ?? '0');
  if (declared > maxBytes) throw new HttpError(413, 'body_too_large');
  const buf = await req.arrayBuffer();
  if (buf.byteLength > maxBytes) throw new HttpError(413, 'body_too_large');
  if (buf.byteLength === 0) return {};
  try {
    return JSON.parse(new TextDecoder().decode(buf));
  } catch {
    throw new HttpError(400, 'invalid_json');
  }
}

export function requireMethod(req: Request, method: string) {
  if (req.method !== method) throw new HttpError(405, 'method_not_allowed');
}

/** Turns thrown errors into short-code responses. */
export async function respond(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.code, ...e.extra }, { status: e.status });
    console.error(e);
    return json({ error: 'server_error' }, { status: 500 });
  }
}
