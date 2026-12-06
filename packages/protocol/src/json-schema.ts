import { z } from 'zod';
import { MorphRequest } from './request.js';

/** JSON Schema for MorphRequest, for factories that don't use TypeScript. */
export function morphRequestJsonSchema(): Record<string, unknown> {
  return {
    $id: 'https://github.com/sanketfirodiya/morph/blob/main/packages/protocol/schema/morph-request.schema.json',
    title: 'MorphRequest',
    ...z.toJSONSchema(MorphRequest, { target: 'draft-2020-12', io: 'input' }),
  };
}
