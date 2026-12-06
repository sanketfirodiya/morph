/**
 * A tiny stand-in for a software factory. It accepts MorphRequests on POST /requests,
 * validates them, logs them, and replies with a reference id.
 *
 *   pnpm --filter stub-factory start          # listens on :4000
 *   MORPH_DESTINATION_URL=http://localhost:4000/requests
 *   MORPH_DESTINATION_TOKEN=dev-token
 */
import { createServer, type Server } from 'node:http';
import { MorphRequest } from '@morphjs/protocol';

export interface StubFactoryOptions {
  token?: string;
  log?: (message: string) => void;
}

export function createStubFactory({ token = 'dev-token', log = console.log }: StubFactoryOptions = {}): Server {
  const received = new Map<string, string>(); // request id -> external id, for idempotency
  let counter = 0;

  return createServer(async (req, res) => {
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(body));
    };

    if (req.method !== 'POST' || req.url !== '/requests') return send(404, { error: 'Not found' });
    if (token && req.headers.authorization !== `Bearer ${token}`) return send(401, { error: 'Bad token' });

    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    let payload: unknown;
    try {
      payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
      return send(400, { error: 'Body must be JSON' });
    }

    const parsed = MorphRequest.safeParse(payload);
    if (!parsed.success) return send(422, { error: 'Not a valid MorphRequest', issues: parsed.error.issues });
    const request = parsed.data;

    const existing = received.get(request.id);
    if (existing) return send(200, { externalId: existing });

    const externalId = `FAC-${++counter}`;
    received.set(request.id, externalId);
    log(
      `[stub-factory] ${externalId} from ${request.requester.tenantId}/${request.requester.id} ` +
        `on ${request.context.route ?? request.context.url}: ${request.text}`,
    );
    send(201, { externalId, url: `http://localhost:4000/requests/${externalId}` });
  });
}

const isMain = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isMain) {
  const port = Number(process.env.PORT ?? 4000);
  createStubFactory({ token: process.env.STUB_FACTORY_TOKEN ?? 'dev-token' }).listen(port, () => {
    console.log(`[stub-factory] listening on http://localhost:${port}/requests`);
  });
}
