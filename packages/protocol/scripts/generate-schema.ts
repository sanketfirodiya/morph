import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { morphRequestJsonSchema } from '../src/json-schema.js';

const out = fileURLToPath(new URL('../schema/morph-request.schema.json', import.meta.url));
writeFileSync(out, JSON.stringify(morphRequestJsonSchema(), null, 2) + '\n');
console.log(`Wrote ${out}`);
