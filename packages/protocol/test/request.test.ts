import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { MorphRequest, morphRequestJsonSchema } from '../src/index.js';

const valid = {
  schemaVersion: '1',
  id: 'req_123',
  createdAt: '2026-12-06T08:00:00Z',
  text: 'Add a site address field to tickets',
  requester: { id: 'user_42', tenantId: 'acme' },
  context: { url: 'https://app.example.com/tickets', route: '/tickets', appVersion: 'abc123' },
};

describe('MorphRequest', () => {
  it('accepts a minimal valid request and defaults attachments', () => {
    const parsed = MorphRequest.parse(valid);
    expect(parsed.attachments).toEqual([]);
  });

  it('rejects a request without a tenant', () => {
    const bad = { ...valid, requester: { id: 'user_42' } };
    expect(MorphRequest.safeParse(bad).success).toBe(false);
  });

  it('rejects empty text', () => {
    expect(MorphRequest.safeParse({ ...valid, text: '' }).success).toBe(false);
  });
});

describe('JSON Schema', () => {
  it('matches the committed schema file (run `pnpm schema` to update)', () => {
    const file = fileURLToPath(new URL('../schema/morph-request.schema.json', import.meta.url));
    const committed = JSON.parse(readFileSync(file, 'utf8'));
    expect(committed).toEqual(morphRequestJsonSchema());
  });
});
