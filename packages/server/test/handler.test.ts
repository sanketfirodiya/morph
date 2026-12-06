import { describe, expect, it, vi } from 'vitest';
import { DeliveryError, type Destination, type MorphRequest } from '@morphjs/protocol';
import { CSRF_HEADER, createMorphHandler, type MorphEvent, type MorphUser } from '../src/index.js';

const ORIGIN = 'https://app.example.com';
const user: MorphUser = { id: 'user_42', tenantId: 'acme', name: 'Dana' };

const body = {
  text: 'Add a site address field to tickets',
  context: { url: `${ORIGIN}/tickets`, route: '/tickets', appVersion: 'abc123' },
};

function fakeDestination(impl?: Destination['deliver']) {
  const deliver = vi.fn<Destination['deliver']>(impl ?? (async (r: MorphRequest) => ({ externalId: `EXT-${r.id}` })));
  return { name: 'fake', deliver } satisfies Destination;
}

function submit(init: { body?: unknown; headers?: Record<string, string>; method?: string } = {}) {
  return new Request(`${ORIGIN}/api/morph/requests`, {
    method: init.method ?? 'POST',
    headers: { 'content-type': 'application/json', origin: ORIGIN, [CSRF_HEADER]: '1', ...init.headers },
    body: init.body === undefined ? JSON.stringify(body) : typeof init.body === 'string' ? init.body : JSON.stringify(init.body),
  });
}

describe('POST /requests', () => {
  it('forwards a valid request with the server-side identity and returns the reference', async () => {
    const destination = fakeDestination(async () => ({ externalId: 'FAC-1', url: 'https://factory/FAC-1' }));
    const handler = createMorphHandler({ getUser: () => user, destination });

    const res = await handler(submit({ body: { ...body, requester: { id: 'spoofed', tenantId: 'evil' } } }));

    expect(res.status).toBe(201);
    const json = await res.json();
    expect(json).toMatchObject({ externalId: 'FAC-1', url: 'https://factory/FAC-1' });
    expect(json.id).toMatch(/^req_/);

    const sent = destination.deliver.mock.calls[0]![0];
    expect(sent.requester).toEqual({ id: 'user_42', tenantId: 'acme', name: 'Dana' });
    expect(sent.text).toBe(body.text);
    expect(sent.schemaVersion).toBe('1');
    expect(sent.attachments).toEqual([]);
  });

  it('uses a valid Idempotency-Key as the request id', async () => {
    const destination = fakeDestination();
    const handler = createMorphHandler({ getUser: () => user, destination });
    await handler(submit({ headers: { 'idempotency-key': 'abc12345-xyz' } }));
    expect(destination.deliver.mock.calls[0]![0].id).toBe('req_abc12345-xyz');
  });

  it('returns 401 when getUser returns null', async () => {
    const handler = createMorphHandler({ getUser: () => null, destination: fakeDestination() });
    expect((await handler(submit())).status).toBe(401);
  });

  it('returns 403 without request:create', async () => {
    const destination = fakeDestination();
    const handler = createMorphHandler({ getUser: () => ({ ...user, permissions: [] }), destination });
    expect((await handler(submit())).status).toBe(403);
    expect(destination.deliver).not.toHaveBeenCalled();
  });

  it('rejects writes without the CSRF header or from another origin', async () => {
    const handler = createMorphHandler({ getUser: () => user, destination: fakeDestination() });
    expect((await handler(submit({ headers: { [CSRF_HEADER]: '' } }))).status).toBe(403);
    expect((await handler(submit({ headers: { origin: 'https://evil.example' } }))).status).toBe(403);
  });

  it('allows configured extra origins', async () => {
    const handler = createMorphHandler({
      getUser: () => user,
      destination: fakeDestination(),
      allowedOrigins: ['https://admin.example.com'],
    });
    expect((await handler(submit({ headers: { origin: 'https://admin.example.com' } }))).status).toBe(201);
  });

  it('returns 400 with issues for an invalid body', async () => {
    const handler = createMorphHandler({ getUser: () => user, destination: fakeDestination() });
    const res = await handler(submit({ body: { text: '', context: {} } }));
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error.code).toBe('invalid_request');
    expect(json.error.issues.length).toBeGreaterThan(0);
  });

  it('returns 400 for non-JSON and 413 for oversized bodies', async () => {
    const handler = createMorphHandler({ getUser: () => user, destination: fakeDestination(), maxBodyBytes: 100 });
    expect((await handler(submit({ body: 'not json' }))).status).toBe(400);
    expect((await handler(submit({ body: { ...body, text: 'x'.repeat(200) } }))).status).toBe(413);
  });

  it('passes a DeliveryError message and retryable flag to the requester', async () => {
    const destination = fakeDestination(async () => {
      throw new DeliveryError('The factory rejected the request (HTTP 503).', { retryable: true, status: 503 });
    });
    const handler = createMorphHandler({ getUser: () => user, destination });
    const res = await handler(submit());
    expect(res.status).toBe(502);
    expect((await res.json()).error).toMatchObject({
      code: 'delivery_failed',
      message: 'The factory rejected the request (HTTP 503).',
      retryable: true,
    });
  });

  it('hides unexpected destination errors behind a generic message', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const destination = fakeDestination(async () => {
      throw new Error('secret internal detail');
    });
    const handler = createMorphHandler({ getUser: () => user, destination });
    const res = await handler(submit());
    expect(res.status).toBe(502);
    expect(JSON.stringify(await res.json())).not.toContain('secret');
    spy.mockRestore();
  });

  it('rate limits per user', async () => {
    const handler = createMorphHandler({
      getUser: () => user,
      destination: fakeDestination(),
      rateLimit: { max: 2, windowMs: 60_000 },
    });
    expect((await handler(submit())).status).toBe(201);
    expect((await handler(submit())).status).toBe(201);
    const third = await handler(submit());
    expect(third.status).toBe(429);
    expect(Number(third.headers.get('retry-after'))).toBeGreaterThan(0);
  });

  it('emits lifecycle events and survives a throwing onEvent hook', async () => {
    const events: MorphEvent['type'][] = [];
    const handler = createMorphHandler({
      getUser: () => user,
      destination: fakeDestination(),
      onEvent: (e) => {
        events.push(e.type);
        throw new Error('logger down');
      },
    });
    expect((await handler(submit())).status).toBe(201);
    expect(events).toEqual(['request.created', 'request.delivered']);
  });

  it('returns a setup error when no destination is configured', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubEnv('MORPH_DESTINATION_URL', '');
    vi.stubEnv('MORPH_DESTINATION', '');
    const handler = createMorphHandler({ getUser: () => user });
    const res = await handler(submit());
    expect(res.status).toBe(500);
    expect(spy).toHaveBeenCalledWith(expect.stringContaining('No Morph destination configured'));
    vi.unstubAllEnvs();
    spy.mockRestore();
  });
});

describe('GET /session', () => {
  it('returns the user and permissions', async () => {
    const handler = createMorphHandler({ getUser: () => user, destination: fakeDestination() });
    const res = await handler(new Request(`${ORIGIN}/api/morph/session`));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      user: { id: 'user_42', tenantId: 'acme', name: 'Dana' },
      permissions: ['request:create'],
      canRequest: true,
    });
  });

  it('returns 401 for signed-out users', async () => {
    const handler = createMorphHandler({ getUser: () => null, destination: fakeDestination() });
    expect((await handler(new Request(`${ORIGIN}/api/morph/session`))).status).toBe(401);
  });
});

describe('routing', () => {
  it('respects a custom basePath and returns 404/405 elsewhere', async () => {
    const handler = createMorphHandler({ getUser: () => user, destination: fakeDestination(), basePath: '/morph/' });
    expect((await handler(new Request(`${ORIGIN}/morph/session`))).status).toBe(200);
    expect((await handler(new Request(`${ORIGIN}/api/morph/session`))).status).toBe(404);
    expect((await handler(new Request(`${ORIGIN}/morph/requests`))).status).toBe(405);
  });
});
