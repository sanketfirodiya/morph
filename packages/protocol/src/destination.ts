import { z } from 'zod';
import type { MorphRequest } from './request.js';

/** What a destination returns when it accepts a request. */
export const DeliveryResult = z.object({
  externalId: z.string().min(1).describe("The request's id in the destination, e.g. a Linear issue id."),
  url: z.string().optional().describe('A link to the request in the destination, if it has one.'),
});
export type DeliveryResult = z.infer<typeof DeliveryResult>;

/** Status values a destination can report (used by the v2 requests dashboard). */
export const RequestState = z.enum(['received', 'in_progress', 'shipped', 'declined']);
export type RequestState = z.infer<typeof RequestState>;

export const RequestStatus = z.object({
  externalId: z.string(),
  state: RequestState,
  note: z.string().optional(),
  updatedAt: z.iso.datetime().optional(),
});
export type RequestStatus = z.infer<typeof RequestStatus>;

/**
 * A place requests go: an HTTP endpoint, Linear, a factory's own API.
 * Implement this to plug any factory or tracker into Morph.
 */
export interface Destination {
  /** Short name for logs and errors, e.g. "http" or "linear". */
  name: string;
  /** Hand the request to the destination and return its reference there. Throw DeliveryError on failure. */
  deliver(request: MorphRequest): Promise<DeliveryResult>;
  /** v2, optional: current status of previously delivered requests, for the requests dashboard. */
  getStatus?(externalIds: string[]): Promise<RequestStatus[]>;
}

/** Thrown by a destination when it can't accept a request. The message is shown to the requester. */
export class DeliveryError extends Error {
  readonly retryable: boolean;
  readonly status: number | undefined;

  constructor(message: string, options: { retryable?: boolean; status?: number; cause?: unknown } = {}) {
    super(message, { cause: options.cause });
    this.name = 'DeliveryError';
    this.retryable = options.retryable ?? true;
    this.status = options.status;
  }
}
