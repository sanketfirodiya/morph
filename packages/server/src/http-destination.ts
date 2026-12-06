import { DeliveryError, type DeliveryResult, type Destination, type MorphRequest } from '@morphjs/protocol';

export interface HttpDestinationOptions {
  /** The factory endpoint that receives each MorphRequest as JSON. */
  url: string;
  /** Sent as `Authorization: Bearer <token>` when set. */
  token?: string;
  /** Extra headers to send with every request. */
  headers?: Record<string, string>;
  /** Give up after this many milliseconds. Default: 15000. */
  timeoutMs?: number;
  /** Custom fetch, mainly for tests. Default: globalThis.fetch. */
  fetch?: typeof fetch;
}

/**
 * POSTs each request as JSON to a URL your factory exposes.
 *
 * The factory should reply 2xx with `{ "externalId": "...", "url"?: "..." }`
 * (`id` is accepted in place of `externalId`). The `Idempotency-Key` header
 * carries the request id so the factory can ignore duplicates.
 */
export function http(options: HttpDestinationOptions): Destination {
  const { url, token, headers = {}, timeoutMs = 15_000 } = options;
  const doFetch = options.fetch ?? globalThis.fetch;
  if (!url) throw new Error('http() destination needs a url (set MORPH_DESTINATION_URL).');

  return {
    name: 'http',
    async deliver(request: MorphRequest): Promise<DeliveryResult> {
      let res: Response;
      try {
        res = await doFetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'Idempotency-Key': request.id,
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
            ...headers,
          },
          body: JSON.stringify(request),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (cause) {
        const timedOut = cause instanceof Error && (cause.name === 'TimeoutError' || cause.name === 'AbortError');
        throw new DeliveryError(
          timedOut ? 'The factory took too long to respond.' : "Couldn't reach the factory.",
          { retryable: true, cause },
        );
      }

      if (!res.ok) {
        throw new DeliveryError(`The factory rejected the request (HTTP ${res.status}).`, {
          status: res.status,
          retryable: res.status >= 500 || res.status === 429,
        });
      }

      const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      const externalId = body?.externalId ?? body?.id;
      if (typeof externalId !== 'string' && typeof externalId !== 'number') {
        throw new DeliveryError('The factory accepted the request but returned no reference id.', {
          status: res.status,
          retryable: false,
        });
      }
      return {
        externalId: String(externalId),
        ...(typeof body?.url === 'string' ? { url: body.url } : {}),
      };
    },
  };
}
