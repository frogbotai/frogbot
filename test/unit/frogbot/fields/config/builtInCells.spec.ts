import { describe, expect, it } from 'vitest';

import { withBuiltInCells } from '../../../../../packages/frogbot/src/fields/config/builtInCells.js';

const builtIn = (name: string, type: string, Cell?: string) => ({
  name,
  type,
  admin: { hidden: true, ...(Cell ? { components: { Cell } } : {}) },
});

describe('withBuiltInCells', () => {
  it("gives Payload's createdAt, updatedAt and _status FrogBot's cell and keeps a field's own", () => {
    const fields = [
      { name: 'title', type: 'text' },
      builtIn('updatedAt', 'date'),
      builtIn('createdAt', 'date', './CreatedCell#CreatedCell'),
      builtIn('_status', 'select'),
      { name: 'dueDate', type: 'date' },
      { name: 'status', type: 'select' },
    ];

    const flattened = fields.map((field) => ({ ...field }));
    withBuiltInCells({ fields, flattenedFields: flattened });

    for (const list of [fields, flattened]) {
      expect(list.map((field) => ('admin' in field ? field.admin : undefined))).toEqual([
        undefined,
        { components: { Cell: '@frogbotai/ui/admin#FieldCell' }, hidden: true },
        { components: { Cell: './CreatedCell#CreatedCell' }, hidden: true },
        { components: { Cell: '@frogbotai/ui/admin#FieldCell' }, hidden: true },
        undefined,
        undefined,
      ]);
    }
  });
});
