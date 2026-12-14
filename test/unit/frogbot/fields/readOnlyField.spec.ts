import { describe, expect, it } from 'vitest';

import { sanitize as sanitizeConfig } from '../../../../packages/frogbot/src/config/sanitize.js';
import type { FrogBotConfig } from '../../../../packages/frogbot/src/config/types.js';
import { sanitizeVectorFields } from '../../../../packages/frogbot/src/fields/config/sanitizeVector.js';
import type { Field } from '../../../../packages/frogbot/src/fields/config/types.js';

const READ_ONLY_FIELD = '@frogbotai/ui/admin#ReadOnlyField';

const DEFAULT = {
  admin: {
    components: { Field: READ_ONLY_FIELD },
    custom: { frogbot: { readOnlyField: true } },
  },
};

function sanitize(fields: Field[]): Field[] {
  return sanitizeVectorFields({ collection: 'deals', fields });
}

describe('the read-only field default', () => {
  it.each<Field>([
    { name: 'title', type: 'text' },
    { name: 'summary', type: 'textarea', admin: { readOnly: true } },
    { name: 'seats', type: 'number', hasMany: true },
    { name: 'closeDate', type: 'date' },
    { name: 'stage', type: 'select', options: ['lead', 'won'] },
    { name: 'size', type: 'radio', options: ['s', 'm'] },
    { name: 'signed', type: 'checkbox' },
    { name: 'email', type: 'email' },
    { name: 'owner', type: 'relationship', relationTo: 'users' },
    { name: 'links', type: 'relationship', relationTo: ['deals', 'users'], hasMany: true },
  ])('goes on a $type field, read-only or not', (field) => {
    expect(sanitize([field])[0]).toMatchObject(DEFAULT);
  });

  it('keeps the field’s other admin keys and FrogBot custom data', () => {
    const [stage] = sanitize([
      {
        name: 'stage',
        type: 'select',
        options: [{ label: 'Won', value: 'won', color: 'green' }],
        admin: { description: 'Where it is', width: '50%' },
      },
    ]);

    expect(stage).toMatchObject({
      admin: {
        components: { Cell: '@frogbotai/ui/admin#FieldCell', Field: READ_ONLY_FIELD },
        custom: { frogbot: { optionColors: { won: 'green' }, readOnlyField: true } },
        description: 'Where it is',
        width: '50%',
      },
    });
  });

  it('leaves a field whose Field is false alone', () => {
    const [plain] = sanitize([
      { name: 'plain', type: 'text', admin: { components: { Field: false } } },
    ]);

    expect(plain).toEqual({ name: 'plain', type: 'text', admin: { components: { Field: false } } });
  });

  it('leaves a field with its own Field component alone', () => {
    const own = './src/components/Summary#Summary';
    const [summary] = sanitize([
      { name: 'summary', type: 'textarea', admin: { components: { Field: own }, readOnly: true } },
    ]);

    expect(summary).toEqual({
      name: 'summary',
      type: 'textarea',
      admin: { components: { Field: own }, readOnly: true },
    });
  });

  it.each<Field>([
    { name: 'photo', type: 'upload', relationTo: 'media' },
    { name: 'notes', type: 'richText' },
    { name: 'data', type: 'json' },
    { name: 'snippet', type: 'code' },
    { name: 'spot', type: 'point' },
    { name: 'deals', type: 'join', collection: 'deals', on: 'owner' },
  ])('skips a $type field', (field) => {
    const admin = (sanitize([field])[0] as { admin?: { components?: { Field?: unknown } } }).admin;

    expect(admin?.components?.Field).toBeUndefined();
  });

  it('reaches fields inside groups, tabs, rows, arrays and blocks', () => {
    const [group, tabs, row, array, blocks] = sanitize([
      { name: 'meta', type: 'group', fields: [{ name: 'a', type: 'text' }] },
      { type: 'tabs', tabs: [{ label: 'One', fields: [{ name: 'b', type: 'number' }] }] },
      { type: 'row', fields: [{ name: 'c', type: 'date' }] },
      { name: 'items', type: 'array', fields: [{ name: 'd', type: 'checkbox' }] },
      {
        name: 'layout',
        type: 'blocks',
        blocks: [{ slug: 'quote', fields: [{ name: 'e', type: 'textarea' }] }],
      },
    ]);

    expect(group).toMatchObject({ fields: [DEFAULT] });
    expect(tabs).toMatchObject({ tabs: [{ fields: [DEFAULT] }] });
    expect(row).toMatchObject({ fields: [DEFAULT] });
    expect(array).toMatchObject({ fields: [DEFAULT] });
    expect(blocks).toMatchObject({ blocks: [{ fields: [DEFAULT] }] });
  });

  it('marks a field read-only under a read-only container, unless it says readOnly false', () => {
    const [group, array, tabs, blocks] = sanitize([
      {
        name: 'locked',
        type: 'group',
        admin: { readOnly: true },
        fields: [
          { name: 'a', type: 'text' },
          { name: 'b', type: 'text', admin: { readOnly: false } },
          { type: 'row', fields: [{ name: 'c', type: 'number' }] },
        ],
      },
      {
        name: 'items',
        type: 'array',
        admin: { readOnly: true },
        fields: [{ name: 'd', type: 'date' }],
      },
      {
        type: 'tabs',
        admin: { readOnly: true },
        tabs: [{ label: 'One', fields: [{ name: 'e', type: 'select', options: ['x'] }] }],
      },
      {
        name: 'layout',
        type: 'blocks',
        admin: { readOnly: true },
        blocks: [{ slug: 'quote', fields: [{ name: 'f', type: 'textarea' }] }],
      },
    ]);

    expect(group).toMatchObject({
      fields: [
        { admin: { readOnly: true } },
        { admin: { readOnly: false } },
        { fields: [{ admin: { readOnly: true } }] },
      ],
    });
    expect(array).toMatchObject({ fields: [{ admin: { readOnly: true } }] });
    expect(tabs).toMatchObject({ tabs: [{ fields: [{ admin: { readOnly: true } }] }] });
    expect(blocks).toMatchObject({ blocks: [{ fields: [{ admin: { readOnly: true } }] }] });
  });

  it('leaves readOnly unset outside a read-only container', () => {
    const [group] = sanitize([
      { name: 'meta', type: 'group', fields: [{ name: 'a', type: 'text' }] },
    ]);

    expect(group).toMatchObject({
      fields: [{ admin: expect.not.objectContaining({ readOnly: true }) }],
    });
  });

  it('keeps the input on a config block that a read-only blocks field names', async () => {
    const config: FrogBotConfig = {
      secret: 'test-secret',
      db: { defaultIDType: 'number' } as FrogBotConfig['db'],
      blocks: [
        { slug: 'hero', fields: [{ name: 'title', type: 'text' }] },
        { slug: 'card', fields: [{ name: 'title', type: 'text' }] },
      ],
      collections: [
        {
          slug: 'pages',
          fields: [
            {
              name: 'locked',
              type: 'group',
              admin: { readOnly: true },
              fields: [{ name: 'layout', type: 'blocks', blocks: ['hero'] }],
            },
            { name: 'content', type: 'blocks', blocks: ['card'] },
          ],
        },
      ],
    };

    const runtime = await sanitizeConfig(config)._internal.payloadConfig;
    const title = (slug: string) =>
      (
        runtime.blocks?.find((block) => block.slug === slug)?.fields[0] as {
          admin?: { components?: { Field?: unknown } };
        }
      )?.admin?.components?.Field;

    expect(title('hero')).toBeUndefined();
    expect(title('card')).toBe(READ_ONLY_FIELD);
  });
});
