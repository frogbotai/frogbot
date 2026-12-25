import { describe, expect, it } from 'vitest';

import { fileSeconds, medianSeconds } from '../../../scripts/browser-durations.mjs';

const log = `
2026-12-25T00:00:01.0000000Z   ✓   1 [crm-setup] › test/browser/auth.setup.ts:57:1 › sign in (4.0s)
2026-12-25T00:00:02.0000000Z   ✓   2 [crm] › test/browser/views.browser.spec.ts:10:1 › opens (45) › fast (900ms)
2026-12-25T00:01:02.0000000Z   ✓   3 [crm] › test/browser/views.browser.spec.ts:20:1 › slow (1.1m)
2026-12-25T00:01:03.0000000Z   ✘   4 [crm] › test/browser/crm.browser.spec.ts:20:1 › fails (30.0s)
2026-12-25T00:01:04.0000000Z   \u001b[32m✓\u001b[39m   5 [crm] › test/browser/crm.browser.spec.ts:20:1 › fails (retry #1) (2.0s)
`;

describe('browser durations', () => {
  it('adds up what the passing tests of each file took', () => {
    const { crm, ...rest } = fileSeconds(log);

    expect(rest).toEqual({});
    expect(crm!['views.browser.spec.ts']).toBeCloseTo(66.9);
    expect(crm!['crm.browser.spec.ts']).toBeCloseTo(2);
  });

  it('records the median of several runs, sorted, in whole seconds', () => {
    const runs = [40.4, 90, 41].map((seconds) => ({ crm: { 'b.ts': seconds, 'a.ts': 0.2 } }));

    expect(JSON.stringify(medianSeconds(runs))).toBe('{"crm":{"a.ts":1,"b.ts":41}}');
  });
});
