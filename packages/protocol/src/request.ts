import { z } from 'zod';

/** Version of the MorphRequest format. Bumped only for breaking changes. */
export const SCHEMA_VERSION = '1' as const;

export const Requester = z
  .object({
    id: z.string().min(1).describe("The requester's id in the vendor's system."),
    tenantId: z.string().min(1).describe("The requester's account (tenant) id in the vendor's system."),
    name: z.string().optional().describe('Display name, if the vendor provides one.'),
  })
  .describe('Who sent the request. Always set by the server from getUser, never by the browser.');

export const Viewport = z.object({
  width: z.number().int().nonnegative(),
  height: z.number().int().nonnegative(),
});

export const RequestContext = z
  .object({
    url: z.string().describe('Full URL of the page the requester was on.'),
    route: z.string().optional().describe('Route pattern, e.g. /tickets/:id, when the router exposes it.'),
    appVersion: z.string().optional().describe('Build or version of the vendor app the requester saw.'),
    viewport: Viewport.optional(),
    locale: z.string().optional(),
    userAgent: z.string().optional(),
  })
  .describe('Context the SDK captured automatically when the request was made.');

export const Screenshot = z
  .object({
    type: z.literal('screenshot'),
    mediaType: z.enum(['image/png', 'image/jpeg', 'image/webp']),
    data: z.string().describe('Base64-encoded image, redacted on the client before upload.'),
  })
  .describe('A screenshot of what the requester saw.');

export const Attachment = z.discriminatedUnion('type', [Screenshot]);

export const MorphRequest = z
  .object({
    schemaVersion: z.literal(SCHEMA_VERSION),
    id: z.string().min(1).describe('Unique id the handler assigns. Safe to use for idempotency.'),
    createdAt: z.iso.datetime().describe('When the requester submitted it (ISO 8601, UTC).'),
    text: z.string().min(1).max(10_000).describe('What the requester asked for, in their words.'),
    requester: Requester,
    context: RequestContext,
    attachments: z.array(Attachment).max(5).default([]),
  })
  .describe('A change request sent from a vendor app to a software factory.');

export type Requester = z.infer<typeof Requester>;
export type RequestContext = z.infer<typeof RequestContext>;
export type Screenshot = z.infer<typeof Screenshot>;
export type Attachment = z.infer<typeof Attachment>;
export type MorphRequest = z.infer<typeof MorphRequest>;

/** What the browser sends to the handler. The handler adds id, createdAt and requester. */
export const SubmitRequestBody = MorphRequest.pick({
  text: true,
  context: true,
  attachments: true,
});
export type SubmitRequestBody = z.infer<typeof SubmitRequestBody>;
