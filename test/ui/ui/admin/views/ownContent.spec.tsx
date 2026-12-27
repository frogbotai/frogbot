import type { SanitizedCollectionConfig } from 'payload';
import { describe, expect, it } from 'vitest';

import { hasOwnContent } from '../../../../../packages/ui/src/admin/views/List/ownContent.js';

const collection = (Cell: unknown, admin: Record<string, unknown> = {}) =>
  ({
    admin,
    fields: [
      { name: 'title', type: 'text' },
      { name: 'count', type: 'number', admin: { components: { Cell } } },
      { name: 'stats', type: 'group', fields: [{ name: 'open', type: 'number' }] },
    ],
  }) as unknown as SanitizedCollectionConfig;

describe('hasOwnContent', () => {
  it.each([
    ['/cells#Count', ['title', 'count'], true],
    [{ path: '/cells#Count' }, ['count'], true],
    ['/cells#Count', ['title', 'stats.open'], false],
    ['@frogbotai/ui/admin#FieldCell', ['count'], false],
    [undefined, ['title', 'count'], false],
  ])('cell %j with columns %j: %s', (Cell, columns, expected) => {
    expect(hasOwnContent({ collectionConfig: collection(Cell), columns })).toBe(expected);
  });

  it("finds an app's own column header", () => {
    const own = (Label: string) =>
      hasOwnContent({
        collectionConfig: {
          admin: {},
          fields: [{ name: 'title', type: 'text', admin: { components: { Label } } }],
        } as unknown as SanitizedCollectionConfig,
        columns: ['title'],
      });

    expect(own('/labels#OpenCount')).toBe(true);
    expect(own('@frogbotai/ui/admin#FieldLabel')).toBe(false);
  });

  it("finds an app's own description, and leaves out plain text", () => {
    const own = (admin: Record<string, unknown>) =>
      hasOwnContent({ collectionConfig: collection(undefined, admin), columns: ['title'] });

    expect(own({ components: { Description: '/admin#OpenCount' } })).toBe(true);
    expect(own({ description: 'Every task.' })).toBe(false);
  });
});
