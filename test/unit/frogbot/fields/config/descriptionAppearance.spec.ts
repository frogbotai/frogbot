import { describe, expect, it } from 'vitest';

import { sanitize } from '../../../../../packages/frogbot/src/config/sanitize.js';
import type { FrogBotConfig } from '../../../../../packages/frogbot/src/config/types.js';
import { sanitizeVectorFields } from '../../../../../packages/frogbot/src/fields/config/sanitizeVector.js';
import type { Field } from '../../../../../packages/frogbot/src/fields/config/types.js';

const LABEL = '@frogbotai/ui/admin/rsc#FieldDescriptionLabel';
const NO_DESCRIPTION = '@frogbotai/ui/admin/rsc#NoFieldDescription';
const READ_ONLY_FIELD = '@frogbotai/ui/admin#ReadOnlyField';
const READ_ONLY_CUSTOM = { frogbot: { readOnlyField: true } };

function sanitizeOne(field: Field): Record<string, any> {
  return sanitizeVectorFields({ collection: 'tasks', fields: [field] })[0];
}

describe('admin.descriptionAppearance', () => {
  it('fills the Label and Description slots for a tooltip and removes the key', () => {
    const field = sanitizeOne({
      name: 'title',
      type: 'text',
      admin: { description: 'Shown in search', descriptionAppearance: 'tooltip' },
    });

    expect(field.admin).toEqual({
      description: 'Shown in search',
      components: { Description: NO_DESCRIPTION, Field: READ_ONLY_FIELD, Label: LABEL },
      custom: READ_ONLY_CUSTOM,
    });
  });

  it('returns a field without the key as the same object', () => {
    const input: Field = { name: 'notes', type: 'code', admin: { description: 'Shown in search' } };

    expect(sanitizeOne(input)).toBe(input);
  });

  it('removes the key and changes nothing else for inline', () => {
    const field = sanitizeOne({
      name: 'title',
      type: 'text',
      admin: { description: 'Shown in search', descriptionAppearance: 'inline' },
    });

    expect(field.admin).toEqual({
      components: { Field: READ_ONLY_FIELD },
      custom: READ_ONLY_CUSTOM,
      description: 'Shown in search',
    });
  });

  it('fills nothing when the field has no description', () => {
    const field = sanitizeOne({
      name: 'title',
      type: 'text',
      admin: { descriptionAppearance: 'tooltip' },
    });

    expect(field.admin).toEqual({
      components: { Field: READ_ONLY_FIELD },
      custom: READ_ONLY_CUSTOM,
    });
  });

  it("keeps the developer's own Label and Description", () => {
    const label = sanitizeOne({
      name: 'title',
      type: 'text',
      admin: {
        components: { Label: '/components/MyLabel#MyLabel' },
        description: 'Shown in search',
        descriptionAppearance: 'tooltip',
      },
    });

    const description = sanitizeOne({
      name: 'title',
      type: 'text',
      admin: {
        components: { Description: '/components/MyDescription#MyDescription' },
        description: 'Shown in search',
        descriptionAppearance: 'tooltip',
      },
    });

    expect(label.admin.components).toEqual({
      Description: NO_DESCRIPTION,
      Field: READ_ONLY_FIELD,
      Label: '/components/MyLabel#MyLabel',
    });
    expect(description.admin.components).toEqual({
      Description: '/components/MyDescription#MyDescription',
      Field: READ_ONLY_FIELD,
      Label: LABEL,
    });
  });

  it('composes with option colors on a select', () => {
    const field = sanitizeOne({
      name: 'priority',
      type: 'select',
      options: [{ label: 'High', value: 'high', color: 'red' }],
      admin: { description: 'How soon', descriptionAppearance: 'tooltip' },
    });

    expect(field.admin.components).toEqual({
      Cell: '@frogbotai/ui/admin#FieldCell',
      Description: NO_DESCRIPTION,
      Field: READ_ONLY_FIELD,
      Label: LABEL,
    });
    expect(field.admin).not.toHaveProperty('descriptionAppearance');
  });

  it('reaches fields inside groups and tabs', () => {
    const [group] = sanitizeVectorFields({
      collection: 'tasks',
      fields: [
        {
          name: 'details',
          type: 'group',
          fields: [
            {
              type: 'tabs',
              tabs: [
                {
                  label: 'More',
                  fields: [
                    {
                      name: 'due',
                      type: 'date',
                      admin: { description: 'When', descriptionAppearance: 'tooltip' },
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    }) as Record<string, any>[];

    expect(group.fields[0].tabs[0].fields[0].admin.components.Label).toBe(LABEL);
  });

  it('removes the key from a field whose label Payload draws as a heading, without filling slots', () => {
    const field = sanitizeOne({
      name: 'details',
      type: 'group',
      fields: [],
      admin: { description: 'More', descriptionAppearance: 'tooltip' } as never,
    });

    expect(field.admin).toEqual({ description: 'More' });
  });

  it.each([
    ['point', { name: 'where', type: 'point' }],
    ['slug', { name: 'slug', type: 'slug', useAsSlug: 'title' }],
  ])('fills no slots on a %s field, whose Payload input ignores them', (_, base) => {
    const field = sanitizeOne({
      ...base,
      admin: { description: 'Help', descriptionAppearance: 'tooltip' },
    } as never);

    expect(field.admin).toEqual({ description: 'Help' });
  });

  it('names the field for an unknown value', () => {
    expect(() =>
      sanitizeOne({
        name: 'title',
        type: 'text',
        admin: { description: 'x', descriptionAppearance: 'popover' as 'tooltip' },
      }),
    ).toThrow(
      "Field 'title' in collection 'tasks': unknown admin.descriptionAppearance 'popover'. Use 'inline' or 'tooltip'. See https://docs.frogbot.ai/fields/overview#description-as-a-tooltip",
    );
  });

  it('names the block for an unknown value in a block', () => {
    expect(() =>
      sanitizeVectorFields({
        block: 'hero',
        fields: [
          {
            name: 'title',
            type: 'text',
            admin: { description: 'x', descriptionAppearance: 'popover' as 'tooltip' },
          },
        ],
      }),
    ).toThrow("Field 'title' in block 'hero': unknown admin.descriptionAppearance 'popover'");
  });

  it('never hands the key to Payload', async () => {
    const config: FrogBotConfig = {
      secret: 'test-secret',
      db: { defaultIDType: 'number' } as FrogBotConfig['db'],
      collections: [
        {
          slug: 'tasks',
          fields: [
            {
              name: 'title',
              type: 'text',
              admin: { description: 'Shown in search', descriptionAppearance: 'tooltip' },
            },
          ],
        },
      ],
    };

    const runtime = await sanitize(config)._internal.payloadConfig;
    const tasks = runtime.collections.find(({ slug }) => slug === 'tasks');

    expect(JSON.stringify(tasks?.fields)).not.toContain('descriptionAppearance');
    expect(tasks?.fields).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'title',
          admin: expect.objectContaining({
            components: { Description: NO_DESCRIPTION, Field: READ_ONLY_FIELD, Label: LABEL },
          }),
        }),
      ]),
    );
  });
});
