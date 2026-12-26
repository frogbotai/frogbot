import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  formatPayloadTokens,
  OUTPUT,
  readPayloadTokens,
} from '../../../scripts/sync-payload-tokens.mjs';

describe('payload-tokens.css', () => {
  it('matches the installed admin panel tokens; run scripts/sync-payload-tokens.mjs after a bump', async () => {
    expect(readFileSync(OUTPUT, 'utf8')).toBe(await formatPayloadTokens());
  });

  it("takes the dark tokens from Payload's dark theme, not its enhanced-contrast mode", () => {
    const names = readPayloadTokens().dark.map(([name]) => name);

    expect(names.filter((name, index) => names.indexOf(name) !== index)).toEqual([]);
  });
});
