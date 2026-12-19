import { describe, expect, it } from 'vitest';

import { sanitizeVectorFields } from '../../../../packages/frogbot/src/fields/config/sanitizeVector.js';
import type { Field } from '../../../../packages/frogbot/src/fields/config/types.js';

const FIELD_CELL = '@frogbotai/ui/admin#FieldCell';

const READ_ONLY_FIELD = '@frogbotai/ui/admin#ReadOnlyField';

function sanitizeOne(field: Field): Field & { admin?: Record<string, any> } {
  return sanitizeVectorFields({ collection: 'tasks', fields: [field] })[0];
}

describe('date field cells', () => {
  it('gives every date field FrogBot’s cell, so lists need no per-field wiring', () => {
    const field = sanitizeOne({
      name: 'dueDate',
      type: 'date',
      admin: { date: { pickerAppearance: 'dayAndTime' }, placeholder: 'No due date' },
    });

    expect(field.admin).toEqual({
      components: { Cell: FIELD_CELL, Field: READ_ONLY_FIELD },
      custom: { frogbot: { readOnlyField: true } },
      date: { pickerAppearance: 'dayAndTime' },
      placeholder: 'No due date',
    });
  });

  it('keeps a date field’s own Cell', () => {
    const field = sanitizeOne({
      name: 'closeDate',
      type: 'date',
      admin: { components: { Cell: './src/components/QuarterCell#QuarterCell' } },
    });

    expect(field.admin?.components).toEqual({
      Cell: './src/components/QuarterCell#QuarterCell',
      Field: READ_ONLY_FIELD,
    });
  });

  it('reaches date fields inside groups', () => {
    const [group] = sanitizeVectorFields({
      collection: 'tasks',
      fields: [{ name: 'schedule', type: 'group', fields: [{ name: 'startsAt', type: 'date' }] }],
    });

    expect(group).toMatchObject({
      fields: [{ admin: { components: { Cell: FIELD_CELL } }, name: 'startsAt' }],
    });
  });
});
