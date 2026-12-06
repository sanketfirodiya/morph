import { fileURLToPath } from 'node:url';

/** Resolve workspace packages to their source so tests don't need a build first. */
export const workspaceAlias = {
  '@morphjs/protocol': fileURLToPath(new URL('./packages/protocol/src/index.ts', import.meta.url)),
};
