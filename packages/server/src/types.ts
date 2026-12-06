import type { DeliveryResult, Destination, MorphRequest } from '@morphjs/protocol';

/** Permissions Morph understands. v0.1 has one. */
export type Permission = 'request:create';

/** Who is making the call, as the vendor's own auth sees it. */
export interface MorphUser {
  /** The user's id in the vendor's system. */
  id: string;
  /** The user's account (tenant) id in the vendor's system. */
  tenantId: string;
  /** Display name, forwarded to the destination. */
  name?: string;
  /** Defaults to ['request:create'] when omitted. */
  permissions?: Permission[];
}

export type MorphEvent =
  | { type: 'request.created'; request: MorphRequest }
  | { type: 'request.delivered'; request: MorphRequest; result: DeliveryResult }
  | { type: 'request.failed'; request: MorphRequest; error: Error };

export interface RateLimitOptions {
  /** Most requests one user can submit per window. */
  max: number;
  /** Window length in milliseconds. */
  windowMs: number;
}

export interface MorphHandlerOptions {
  /**
   * Identify the caller with your existing auth (session cookie, header, etc.).
   * Return null to deny access; the launcher then stays hidden.
   */
  getUser: (req: Request) => MorphUser | null | Promise<MorphUser | null>;
  /** Where requests go. Defaults to the destination described by MORPH_DESTINATION* environment variables. */
  destination?: Destination;
  /** URL path the handler is mounted at. Default: /api/morph */
  basePath?: string;
  /**
   * Per-user limit on submissions, kept in memory per server instance.
   * Default: 20 per user per day. Pass false to turn off.
   */
  rateLimit?: RateLimitOptions | false;
  /** Largest request body accepted, in bytes. Default: 5 MB (room for one screenshot). */
  maxBodyBytes?: number;
  /** Extra origins allowed to call the handler (besides the handler's own origin). */
  allowedOrigins?: string[];
  /** Called for every request lifecycle event, e.g. to log to your own systems. Errors thrown here are ignored. */
  onEvent?: (event: MorphEvent) => void | Promise<void>;
}

/** A fetch-style handler: works with Next.js route handlers, Hono, Bun, Deno and Cloudflare Workers. */
export type MorphHandler = (req: Request) => Promise<Response>;
