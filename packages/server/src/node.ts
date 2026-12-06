import type { IncomingMessage, ServerResponse } from 'node:http';
import type { MorphHandler } from './types.js';

/**
 * Adapts a Morph handler to Node's `(req, res)` signature, for Express, Fastify (via middie) or `node:http`.
 *
 * ```ts
 * app.use('/api/morph', toNodeHandler(handler));
 * ```
 *
 * Works whether or not a body parser ran first: if `req.body` is already set, it's re-serialized.
 */
export function toNodeHandler(handler: MorphHandler) {
  return async (req: IncomingMessage & { body?: unknown; originalUrl?: string }, res: ServerResponse) => {
    const protocol = (req.headers['x-forwarded-proto'] as string | undefined)?.split(',')[0] ?? 'http';
    const host = req.headers.host ?? 'localhost';
    // Express strips the mount path from req.url; originalUrl keeps it.
    const url = new URL(req.originalUrl ?? req.url ?? '/', `${protocol}://${host}`);

    const headers = new Headers();
    for (const [name, value] of Object.entries(req.headers)) {
      if (value === undefined) continue;
      headers.set(name, Array.isArray(value) ? value.join(', ') : value);
    }

    let body: string | undefined;
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      if (req.body !== undefined) {
        body = typeof req.body === 'string' ? req.body : JSON.stringify(req.body);
        headers.delete('content-length');
      } else {
        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(chunk as Buffer);
        body = Buffer.concat(chunks).toString('utf8');
      }
    }

    const response = await handler(new Request(url, { method: req.method ?? 'GET', headers, body }));
    res.statusCode = response.status;
    response.headers.forEach((value, name) => res.setHeader(name, value));
    res.end(Buffer.from(await response.arrayBuffer()));
  };
}
