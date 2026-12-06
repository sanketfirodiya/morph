import {
  DeliveryError,
  MorphRequest,
  SCHEMA_VERSION,
  SubmitRequestBody,
  type Destination,
} from '@morphjs/protocol';
import { destinationFromEnv } from './env.js';
import type { MorphEvent, MorphHandler, MorphHandlerOptions, MorphUser, Permission } from './types.js';

/** Header the SDK sends on writes. Browsers can't add it cross-site without a CORS preflight, which blocks CSRF. */
export const CSRF_HEADER = 'x-morph-request';

const DEFAULT_PERMISSIONS: Permission[] = ['request:create'];
const IDEMPOTENCY_KEY = /^[A-Za-z0-9_-]{8,128}$/;

type ErrorCode =
  | 'unauthorized'
  | 'forbidden'
  | 'csrf'
  | 'invalid_request'
  | 'payload_too_large'
  | 'rate_limited'
  | 'delivery_failed'
  | 'not_found'
  | 'method_not_allowed'
  | 'internal';

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers },
  });
}

function error(status: number, code: ErrorCode, message: string, extra: Record<string, unknown> = {}): Response {
  return json(status, { error: { code, message, ...extra } });
}

function normalizeBasePath(path: string): string {
  const trimmed = '/' + path.replace(/^\/+|\/+$/g, '');
  return trimmed === '/' ? '' : trimmed;
}

/** Fixed-window, in-memory, per-user counter. Good enough for one instance; use your own limiter at scale. */
function createRateLimiter(max: number, windowMs: number) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  return (key: string, now = Date.now()): { ok: boolean; retryAfterSec: number } => {
    const entry = hits.get(key);
    if (!entry || entry.resetAt <= now) {
      hits.set(key, { count: 1, resetAt: now + windowMs });
      if (hits.size > 10_000) {
        for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
      }
      return { ok: true, retryAfterSec: 0 };
    }
    if (entry.count >= max) return { ok: false, retryAfterSec: Math.ceil((entry.resetAt - now) / 1000) };
    entry.count += 1;
    return { ok: true, retryAfterSec: 0 };
  };
}

/**
 * Creates the Morph request handler for your backend.
 *
 * It's a standard fetch handler `(Request) => Promise<Response>`. Mount it at `basePath`
 * (default `/api/morph`). For Express or plain Node, wrap it with `toNodeHandler`.
 */
export function createMorphHandler(options: MorphHandlerOptions): MorphHandler {
  const basePath = normalizeBasePath(options.basePath ?? '/api/morph');
  const maxBodyBytes = options.maxBodyBytes ?? 5 * 1024 * 1024;
  const rateLimit =
    options.rateLimit === false
      ? null
      : createRateLimiter(options.rateLimit?.max ?? 20, options.rateLimit?.windowMs ?? 24 * 60 * 60 * 1000);
  const allowedOrigins = new Set((options.allowedOrigins ?? []).map((o) => o.replace(/\/+$/, '')));

  // Resolve lazily so a missing env var surfaces as a clear error on first use, not at import time.
  let destination: Destination | undefined = options.destination;
  const getDestination = () => (destination ??= destinationFromEnv());

  const emit = async (event: MorphEvent) => {
    try {
      await options.onEvent?.(event);
    } catch {
      // Logging hooks must never break a request.
    }
  };

  const authenticate = async (req: Request): Promise<MorphUser | Response> => {
    const user = await options.getUser(req);
    if (!user) return error(401, 'unauthorized', 'Sign in to request changes.');
    if (!user.id || !user.tenantId) {
      throw new Error('getUser must return both id and tenantId.');
    }
    return user;
  };

  const checkOrigin = (req: Request): Response | null => {
    if (req.headers.get(CSRF_HEADER) !== '1') {
      return error(403, 'csrf', `Missing ${CSRF_HEADER} header.`);
    }
    const origin = req.headers.get('origin');
    if (origin) {
      const own = new URL(req.url).origin;
      if (origin !== own && !allowedOrigins.has(origin)) {
        return error(403, 'csrf', 'This origin is not allowed to submit requests.');
      }
    }
    return null;
  };

  const handleSession = async (req: Request): Promise<Response> => {
    const auth = await authenticate(req);
    if (auth instanceof Response) return auth;
    const permissions = auth.permissions ?? DEFAULT_PERMISSIONS;
    return json(200, {
      user: { id: auth.id, tenantId: auth.tenantId, ...(auth.name ? { name: auth.name } : {}) },
      permissions,
      canRequest: permissions.includes('request:create'),
    });
  };

  const handleSubmit = async (req: Request): Promise<Response> => {
    const originError = checkOrigin(req);
    if (originError) return originError;

    const auth = await authenticate(req);
    if (auth instanceof Response) return auth;
    if (!(auth.permissions ?? DEFAULT_PERMISSIONS).includes('request:create')) {
      return error(403, 'forbidden', "You don't have permission to request changes.");
    }

    const declaredLength = Number(req.headers.get('content-length') ?? 0);
    if (declaredLength > maxBodyBytes) return error(413, 'payload_too_large', 'The request is too large.');
    const raw = await req.text();
    if (new TextEncoder().encode(raw).byteLength > maxBodyBytes) {
      return error(413, 'payload_too_large', 'The request is too large.');
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(raw);
    } catch {
      return error(400, 'invalid_request', 'The request body must be JSON.');
    }
    const body = SubmitRequestBody.safeParse(parsedJson);
    if (!body.success) {
      return error(400, 'invalid_request', 'The request is missing something or has an invalid field.', {
        issues: body.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      });
    }

    if (rateLimit) {
      const limit = rateLimit(`${auth.tenantId}:${auth.id}`);
      if (!limit.ok) {
        return json(
          429,
          { error: { code: 'rate_limited', message: "You've sent a lot of requests. Try again later." } },
          { 'Retry-After': String(limit.retryAfterSec) },
        );
      }
    }

    // A client-supplied idempotency key becomes the request id, so the factory can drop duplicates
    // even though Morph itself stores nothing.
    const key = req.headers.get('idempotency-key');
    const id = key && IDEMPOTENCY_KEY.test(key) ? `req_${key}` : `req_${crypto.randomUUID()}`;

    const request = MorphRequest.parse({
      schemaVersion: SCHEMA_VERSION,
      id,
      createdAt: new Date().toISOString(),
      text: body.data.text,
      requester: { id: auth.id, tenantId: auth.tenantId, ...(auth.name ? { name: auth.name } : {}) },
      context: body.data.context,
      attachments: body.data.attachments,
    });
    await emit({ type: 'request.created', request });

    let dest: Destination;
    try {
      dest = getDestination();
    } catch (cause) {
      const err = cause instanceof Error ? cause : new Error(String(cause));
      await emit({ type: 'request.failed', request, error: err });
      console.error(`[morph] ${err.message}`);
      return error(500, 'internal', 'Requests are not set up yet. Please contact support.');
    }

    try {
      const result = await dest.deliver(request);
      await emit({ type: 'request.delivered', request, result });
      return json(201, { id: request.id, externalId: result.externalId, ...(result.url ? { url: result.url } : {}) });
    } catch (cause) {
      const err = cause instanceof Error ? cause : new Error(String(cause));
      await emit({ type: 'request.failed', request, error: err });
      if (err instanceof DeliveryError) {
        return error(502, 'delivery_failed', err.message, { retryable: err.retryable, id: request.id });
      }
      console.error(`[morph] ${dest.name} destination failed:`, err);
      return error(502, 'delivery_failed', "Your request couldn't be sent. Please try again.", {
        retryable: true,
        id: request.id,
      });
    }
  };

  return async (req: Request): Promise<Response> => {
    try {
      const path = new URL(req.url).pathname.replace(/\/+$/, '');
      if (!path.startsWith(basePath)) return error(404, 'not_found', 'Not found.');
      const route = path.slice(basePath.length) || '/';

      if (route === '/session') {
        return req.method === 'GET' ? await handleSession(req) : error(405, 'method_not_allowed', 'Use GET.');
      }
      if (route === '/requests') {
        return req.method === 'POST' ? await handleSubmit(req) : error(405, 'method_not_allowed', 'Use POST.');
      }
      return error(404, 'not_found', 'Not found.');
    } catch (err) {
      console.error('[morph] Unexpected error:', err);
      return error(500, 'internal', 'Something went wrong.');
    }
  };
}
