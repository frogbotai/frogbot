import { describe, expect, it } from 'vitest';

import { filenameWhere } from '../../../../packages/frogbot/src/uploads/filenameWhere';

describe('filenameWhere', () => {
  it('matches the main file and its original', () => {
    expect(filenameWhere({ filename: 'a.png' })).toEqual({
      or: [{ filename: { equals: 'a.png' } }, { 'original.filename': { equals: 'a.png' } }],
    });
  });

  it("matches each of the collection's variants", () => {
    const { or } = filenameWhere({
      filename: 'a-400.png',
      upload: { variants: [{ name: 'card' }] },
    });

    expect(or).toContainEqual({ 'variants.card.filename': { equals: 'a-400.png' } });
  });
});
