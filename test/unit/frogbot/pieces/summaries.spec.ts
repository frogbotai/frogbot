import { describe, expect, it, vi } from 'vitest';

vi.mock('frogbot/pieces', () => import('../../../../packages/frogbot/src/exports/pieces.js'));

import { pieceDirs, pieceSummaryRows } from './pieceSummaries.js';

const swept = pieceDirs().filter((dir) => dir < 'piece-m');
const broken = /undefined|null|NaN|\[object Object\]/;

describe('piece action summaries', () => {
  it.each(swept)('%s labels and summarizes every action', async (dir) => {
    const rows = await pieceSummaryRows(dir);

    for (const row of rows) {
      const name = `${row.piece}.${row.action}`;

      expect(row.label, name).toBeTruthy();
      expect(row.hasSummary, name).toBe(true);

      for (const text of [row.one, row.three, row.required]) {
        expect(text, name).toMatch(/^[a-z]/);
        expect(text, name).not.toMatch(broken);
      }

      expect(row.blank, name).not.toMatch(broken);
      expect(row.blank, name).not.toMatch(/'\s*'/);
    }
  });
});
