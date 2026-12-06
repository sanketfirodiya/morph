# @morphjs/server

The Morph handler for your backend. It identifies the user with your existing auth and forwards each change request to your software factory. It stores nothing.

## Setup

```bash
pnpm add @morphjs/server
```

```bash
# .env
MORPH_DESTINATION_URL=https://factory.example.com/requests
MORPH_DESTINATION_TOKEN=...   # sent as Authorization: Bearer
```

### Next.js (App Router)

```ts
// app/api/morph/[...route]/route.ts
import { createMorphHandler } from '@morphjs/server';
import { auth } from '@/lib/auth';

const handler = createMorphHandler({
  getUser: async () => {
    const session = await auth();
    if (!session) return null;
    return { id: session.user.id, tenantId: session.user.accountId, name: session.user.name };
  },
});

export { handler as GET, handler as POST };
```

### Express

```ts
import { createMorphHandler, toNodeHandler } from '@morphjs/server';

const handler = createMorphHandler({
  getUser: (req) => lookUpSessionFromCookie(req.headers.get('cookie')),
});

app.use('/api/morph', toNodeHandler(handler));
```

The handler is a standard fetch handler, `(Request) => Promise<Response>`, so Hono, Bun, Deno and Cloudflare Workers can use it directly.

## Options

| Option | Default | What it does |
| --- | --- | --- |
| `getUser(req)` | required | Returns `{ id, tenantId, name?, permissions? }`, or `null` to deny. Identity always comes from here, never from the browser. |
| `destination` | from env | Where requests go, e.g. `http({ url, token })`. |
| `basePath` | `/api/morph` | Where the handler is mounted. |
| `rateLimit` | 20 per user per day | `{ max, windowMs }`, or `false`. In memory, per server instance. |
| `maxBodyBytes` | 5 MB | Largest request accepted. |
| `allowedOrigins` | `[]` | Extra origins allowed to submit, besides the handler's own. |
| `onEvent(event)` | none | `request.created`, `request.delivered`, `request.failed`, for your own logging. |

## Endpoints

- `GET  {basePath}/session` returns the current user and whether they can request changes, or 401.
- `POST {basePath}/requests` validates and forwards a request. It needs the `x-morph-request: 1` header (the React SDK sends it), which blocks cross-site forgery. It returns `201 { id, externalId, url? }`, or `502 { error: { code: 'delivery_failed', message, retryable } }` if the factory fails. Nothing is retried automatically.

## What your factory receives

`http()` POSTs a [`MorphRequest`](../protocol) as JSON, with `Authorization: Bearer <token>` and `Idempotency-Key: <request id>`. Reply `2xx` with `{ "externalId": "...", "url": "..." }`. If the same id arrives twice (the user retried), return the original reference.

To try it locally, run the stub factory in `examples/stub-factory`.
