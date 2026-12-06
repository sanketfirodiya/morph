# Morph v0.1 spec (summary)

The full, living spec is drafted in a shared doc and will be copied here once it settles. This page records the decisions the code depends on.

## What Morph is

A React component plus a server package that bridges a vendor's app and a software factory. The vendor mounts `RequestLauncher` in its app and `createMorphHandler` in its backend. The handler identifies the user through the vendor's existing login and forwards each request, with its context, to a destination configured in environment variables. Morph stores nothing; the destination is the system of record.

## Decisions

- **Framework, not a service.** Everything runs in the vendor's infrastructure. A hosted mode, with JWT auth, may come later.
- **Auth:** the vendor's session cookie. The handler calls `getUser(req)`; `null` means no access. Requester and tenant ids always come from `getUser`, never from the browser.
- **Access control:** the vendor decides in `getUser`. v0.1 understands one permission, `request:create`.
- **Delivery:** synchronous. The handler forwards while the submit call waits. Failures go back to the requester, who can retry. No background retries, callbacks or event streams.
- **Destinations:** `http()` first (POST of the `MorphRequest` JSON to `MORPH_DESTINATION_URL` with `MORPH_DESTINATION_TOKEN` as a bearer token), then `linear()`. `warp()` next, via Warp's agent API.
- **Protocol:** `MorphRequest` is the one contract every destination receives. It's defined in `@morphjs/protocol` with zod and published as JSON Schema.
- **UI in v0.1:** the launcher only, with a request form and a confirmation. Point mode, `RequestButton` and `openRequest()` come later.

## Phases

1. **v0.1, intake:** submit with context, forward, confirm.
2. **v0.2, conversation:** the factory asks clarifying questions in an in-app chat session relayed by the handler; the request becomes `ready` when the session ends.
3. **v2, status:** an embeddable requests dashboard backed by an optional `Destination.getStatus`.

## Build order

1. Repo and protocol (this commit)
2. Server: `createMorphHandler`, env config, `http()`, tested against a stub factory
3. React: provider, launcher, request form, confirmation, context capture, example app
4. Linear: `linear()`, error handling, rate limits
5. Release: docs, quickstart, first public release
