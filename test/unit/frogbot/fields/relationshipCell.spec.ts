import { describe, expect, it } from 'vitest';

import { sanitizeVectorFields } from '../../../../packages/frogbot/src/fields/config/sanitizeVector.js';
import type { Field } from '../../../../packages/frogbot/src/fields/config/types.js';

const FIELD_CELL = '@frogbotai/ui/admin#FieldCell';

function sanitize(field: Field): Field {
  const [result] = sanitizeVectorFields({ collection: 'pins', fields: [field] });

  return result;
}

describe('relationship cells', () => {
  it.each<[string, Field]>([
    ['relationship', { name: 'board', type: 'relationship', relationTo: 'boards' }],
    ['upload', { name: 'photo', type: 'upload', relationTo: 'media' }],
    ['join', { name: 'pins', type: 'join', collection: 'pins', on: 'board' }],
  ])('gives a %s field the FieldCell List Cell', (_, field) => {
    expect(sanitize(field)).toMatchObject({ admin: { components: { Cell: FIELD_CELL } } });
  });

  it("keeps the developer's own Cell and other admin keys", () => {
    const field = sanitize({
      name: 'board',
      type: 'relationship',
      relationTo: 'boards',
      admin: { components: { Cell: './BoardCell#Cell' }, description: 'Where it lives' },
    });

    expect(field).toMatchObject({
      admin: { components: { Cell: './BoardCell#Cell' }, description: 'Where it lives' },
    });
  });

  it("gives a preview: 'large' upload both the large class and the FieldCell", () => {
    const field = sanitize({
      name: 'photo',
      type: 'upload',
      relationTo: 'media',
      preview: 'large',
    });

    expect(field).not.toHaveProperty('preview');
    expect(field).toMatchObject({
      admin: { className: 'fb-upload-preview--large', components: { Cell: FIELD_CELL } },
    });
  });

  it('reaches relationship fields inside groups', () => {
    const field = sanitize({
      name: 'meta',
      type: 'group',
      fields: [{ name: 'board', type: 'relationship', relationTo: 'boards' }],
    });

    expect(field).toMatchObject({ fields: [{ admin: { components: { Cell: FIELD_CELL } } }] });
  });
});
