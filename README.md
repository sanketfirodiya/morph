# Morph

Let your customers request changes from inside your product, and route each request, with its context, to any software factory.

Morph is a framework, not a service. You add a React launcher to your app and mount a small handler in your own backend. The handler identifies the user through your existing login and forwards each request to the destination you configure: an HTTP endpoint your factory exposes, Linear, or a factory's own API. Morph stores nothing.

> Status: early development. Not yet published to npm.

## Packages

| Package | What it is |
| --- | --- |
| [`@morphjs/protocol`](packages/protocol) | `MorphRequest` types, its JSON Schema, and the `Destination` interface |
| [`@morphjs/server`](packages/server) | `createMorphHandler` for your backend, plus the `http()` destination (`linear()` coming) |
| [`@morphjs/react`](packages/react) | `MorphProvider` and `RequestLauncher` for your React app |

## How it fits together

```
Your React app ──► Morph handler (your backend) ──► Destination (factory endpoint, Linear, Warp)
  launcher          getUser + forward                 replies with its reference
```

## For factory builders

Every destination receives a `MorphRequest`. If your factory isn't written in TypeScript, validate payloads against [`morph-request.schema.json`](packages/protocol/schema/morph-request.schema.json).

## Development

```bash
pnpm install
pnpm test        # run all tests
pnpm typecheck
pnpm build
pnpm schema      # regenerate the JSON Schema after changing MorphRequest
pnpm --filter stub-factory start   # a local factory endpoint on :4000 for manual testing
```

The full design is in [docs/spec.md](docs/spec.md).

## License

MIT
