import { describe, expect, it, vi } from 'vitest';
import { DeliveryError, type MorphRequest } from '@morphjs/protocol';
import { destinationFromEnv, http } from '../src/index.js';

const request: MorphRequest = {
  schemaVersion: '1',
  id: 'req_1',
  createdAt: '2026-12-06T08:00:00.000Z',
  text: 'Add a site address field',
  requester: { id: 'user_42', tenantId: 'acme' },
  context: { url: 'https://app.example.com/tickets' },
  attachments: [],
};

const reply = (status: number, body: unknown) =>
  vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));

describe('http()', () => {
  it('POSTs JSON with bearer token and idempotency key, and returns the reference', async () => {
    const fetch = reply(201, { externalId: 'FAC-7', url: 'https://factory/FAC-7' });
    const dest = http({ url: 'https://factory/requests', token: 'secret', fetch });

    await expect(dest.deliver(request)).resolves.toEqual({ externalId: 'FAC-7', url: 'https://factory/FAC-7' });

    const [url, init] = fetch.mock.calls[0]! as unknown as [string, RequestInit];
    expect(url).toBe('https://factory/requests');
    expect(init.method).toBe('POST');
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer secret');
    expect(headers['Idempotency-Key']).toBe('req_1');
    expect(JSON.parse(init.body as string)).toEqual(request);
  });

  it('accepts `id` in place of `externalId`', async () => {
    const dest = http({ url: 'https://factory/requests', fetch: reply(200, { id: 123 }) });
    await expect(dest.deliver(request)).resolves.toEqual({ externalId: '123' });
  });

  it('maps 5xx and 429 to retryable errors, 4xx to non-retryable', async () => {
    const e503 = await http({ url: 'u', fetch: reply(503, {}) }).deliver(request).catch((e) => e);
    expect(e503).toBeInstanceOf(DeliveryError);
    expect(e503.retryable).toBe(true);
    expect(e503.status).toBe(503);

    const e429 = await http({ url: 'u', fetch: reply(429, {}) }).deliver(request).catch((e) => e);
    expect(e429.retryable).toBe(true);

    const e400 = await http({ url: 'u', fetch: reply(400, {}) }).deliver(request).catch((e) => e);
    expect(e400.retryable).toBe(false);
  });

  it('fails clearly when the reply has no reference id', async () => {
    const err = await http({ url: 'u', fetch: reply(200, { ok: true }) }).deliver(request).catch((e) => e);
    expect(err).toBeInstanceOf(DeliveryError);
    expect(err.message).toMatch(/no reference id/);
  });

  it('turns network errors and timeouts into retryable DeliveryErrors', async () => {
    const down = vi.fn(async () => {
      throw new TypeError('fetch failed');
    });
    const err = await http({ url: 'u', fetch: down }).deliver(request).catch((e) => e);
    expect(err).toBeInstanceOf(DeliveryError);
    expect(err.retryable).toBe(true);

    const slow = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal!.reason))),
    );
    const timeout = await http({ url: 'u', fetch: slow as unknown as typeof fetch, timeoutMs: 10 })
      .deliver(request)
      .catch((e) => e);
    expect(timeout.message).toMatch(/too long/);
  });
});

describe('destinationFromEnv()', () => {
  it('builds http() from MORPH_DESTINATION_URL', () => {
    expect(destinationFromEnv({ MORPH_DESTINATION_URL: 'https://factory/requests' }).name).toBe('http');
  });

  it('explains what is missing', () => {
    expect(() => destinationFromEnv({})).toThrow(/No Morph destination configured/);
    expect(() => destinationFromEnv({ MORPH_DESTINATION: 'http' })).toThrow(/MORPH_DESTINATION_URL/);
    expect(() => destinationFromEnv({ MORPH_DESTINATION: 'linear' })).toThrow(/isn't available yet/);
    expect(() => destinationFromEnv({ MORPH_DESTINATION: 'carrier-pigeon' })).toThrow(/Unknown/);
  });
});
