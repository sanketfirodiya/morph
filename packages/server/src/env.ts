import type { Destination } from '@morphjs/protocol';
import { http } from './http-destination.js';

type Env = Record<string, string | undefined>;

function processEnv(): Env {
  // Avoid a hard dependency on Node types/globals so the handler also runs on edge runtimes.
  const g = globalThis as { process?: { env?: Env } };
  return g.process?.env ?? {};
}

/**
 * Builds the destination described by environment variables:
 *
 * - `MORPH_DESTINATION`: `http` (default when a URL is set). `linear` and `warp` are coming.
 * - `MORPH_DESTINATION_URL`: the factory endpoint, for `http`.
 * - `MORPH_DESTINATION_TOKEN`: sent as a bearer token, for `http`.
 */
export function destinationFromEnv(env: Env = processEnv()): Destination {
  const kind = (env.MORPH_DESTINATION ?? (env.MORPH_DESTINATION_URL ? 'http' : '')).trim().toLowerCase();

  switch (kind) {
    case 'http': {
      const url = env.MORPH_DESTINATION_URL;
      if (!url) throw new Error('MORPH_DESTINATION=http needs MORPH_DESTINATION_URL.');
      return http({ url, ...(env.MORPH_DESTINATION_TOKEN ? { token: env.MORPH_DESTINATION_TOKEN } : {}) });
    }
    case 'linear':
    case 'warp':
      throw new Error(`The ${kind} destination isn't available yet. Use MORPH_DESTINATION=http for now.`);
    case '':
      throw new Error(
        'No Morph destination configured. Set MORPH_DESTINATION_URL (and optionally MORPH_DESTINATION_TOKEN), ' +
          'or pass `destination` to createMorphHandler.',
      );
    default:
      throw new Error(`Unknown MORPH_DESTINATION "${kind}". Supported: http.`);
  }
}
