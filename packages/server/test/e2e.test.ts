import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createStubFactory } from '../../../examples/stub-factory/index.js';
import { CSRF_HEADER, createMorphHandler, http, toNodeHandler } from '../src/index.js';

const listen = (server: Server) =>
  new Promise<string>((resolve) =>
    server.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)),
  );

describe('end to end: Node app -> Morph handler -> stub factory', () => {
  const logs: string[] = [];
  const factory = createStubFactory({ token: 'test-token', log: (m) => logs.push(m) });
  let app: Server;
  let appUrl = '';

  beforeAll(async () => {
    const factoryUrl = await listen(factory);
    const handler = createMorphHandler({
      // Stand-in for the vendor's session lookup.
      getUser: (req) =>
        req.headers.get('cookie') === 'session=valid' ? { id: 'user_42', tenantId: 'acme', name: 'Dana' } : null,
      destination: http({ url: `${factoryUrl}/requests`, token: 'test-token' }),
    });
    app = createServer(toNodeHandler(handler));
    appUrl = await listen(app);
  });

  afterAll(() => {
    app?.close();
    factory.close();
  });

  const post = (headers: Record<string, string> = {}) =>
    fetch(`${appUrl}/api/morph/requests`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        cookie: 'session=valid',
        origin: appUrl,
        [CSRF_HEADER]: '1',
        ...headers,
      },
      body: JSON.stringify({ text: 'Show open tickets on a map', context: { url: `${appUrl}/tickets`, route: '/tickets' } }),
    });

  it('delivers a request and returns the factory reference', async () => {
    const res = await post({ 'idempotency-key': 'first-request-1' });
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ id: 'req_first-request-1', externalId: 'FAC-1' });
    expect(logs[0]).toContain('acme/user_42 on /tickets: Show open tickets on a map');
  });

  it('lets the factory drop a retried duplicate', async () => {
    const res = await post({ 'idempotency-key': 'first-request-1' });
    expect(await res.json()).toMatchObject({ externalId: 'FAC-1' });
    expect(logs).toHaveLength(1);
  });

  it('rejects signed-out callers before anything reaches the factory', async () => {
    const res = await post({ cookie: 'session=expired' });
    expect(res.status).toBe(401);
    expect(logs).toHaveLength(1);
  });
});
