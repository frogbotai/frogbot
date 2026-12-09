import { describe, expect, it } from 'vitest';

import { withTimestampCells } from '../../../../../packages/frogbot/src/fields/config/timestamps.js';

const stamp = (name: string, Cell?: string) => ({
  name,
  type: 'date',
  admin: { hidden: true, ...(Cell ? { components: { Cell } } : {}) },
});

describe('withTimestampCells', () => {
  it("gives Payload's createdAt and updatedAt FrogBot's date cell and keeps a field's own", () => {
    const fields = [
      { name: 'title', type: 'text' },
      stamp('updatedAt'),
      stamp('createdAt', './CreatedCell#CreatedCell'),
      { name: 'dueDate', type: 'date' },
    ];

    const flattened = fields.map((field) => ({ ...field }));
    withTimestampCells({ fields, flattenedFields: flattened });

    for (const list of [fields, flattened]) {
      expect(list.map((field) => ('admin' in field ? field.admin : undefined))).toEqual([
        undefined,
        { components: { Cell: '@frogbotai/ui/admin#FieldCell' }, hidden: true },
        { components: { Cell: './CreatedCell#CreatedCell' }, hidden: true },
        undefined,
      ]);
    }
  });
});
