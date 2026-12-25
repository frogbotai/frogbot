import type { Field } from 'payload';
import { describe, expect, it } from 'vitest';

import { sanitizeVectorFields } from '../../../../../packages/frogbot/src/fields/config/sanitizeVector.js';
import { resolveInlineAdd } from '../../../../../packages/ui/src/admin/views/List/inlineAddFields.js';

const fields: Field[] = [
  { name: 'title', type: 'text', required: true },
  { name: 'status', type: 'select', defaultValue: 'todo', options: ['todo', 'done'] },
  { name: 'priority', type: 'select', options: ['low', 'high'] },
  { name: 'project', type: 'relationship', relationTo: 'projects', required: true },
];

const resolve = (
  options: { canCreate?: boolean; enabled?: boolean; extra?: Field[]; where?: object } = {},
) =>
  resolveInlineAdd({
    canCreate: options.canCreate ?? true,
    collectionConfig: {
      admin: { useAsTitle: 'title' },
      fields: [...fields, ...(options.extra ?? [])],
      slug: 'tasks',
    } as never,
    enabled: options.enabled ?? true,
    where: options.where as never,
  });

describe('resolveInlineAdd', () => {
  it('is off with inlineAdd: false or without create access', () => {
    expect(resolve({ enabled: false })).toBeUndefined();
    expect(resolve({ canCreate: false })).toBeUndefined();
  });

  it('puts the filters and then the group into the new record', () => {
    const setup = resolve({
      where: { and: [{ status: { equals: 'done' } }, { priority: { equals: 'high' } }] },
    })!({ status: 'todo' });

    expect(setup.data).toEqual({ priority: 'high', status: 'todo' });
  });

  it('never copies the id or timestamps a filter names', () => {
    const setup = resolve({
      extra: [
        { name: 'id', type: 'number' },
        { name: 'createdAt', type: 'date' },
      ],
      where: { and: [{ id: { equals: 7 } }, { createdAt: { equals: '2026-01-01' } }] },
    })!();

    expect(setup.data).toEqual({});
  });

  it('shows an empty required relationship as a picker, and drops it once a filter fills it', () => {
    expect(resolve()!().pickers).toEqual(['project']);
    expect(resolve({ where: { project: { equals: 3 } } })!().pickers).toEqual([]);
  });

  it('sends Enter to the form when a required field cannot edit in the row', () => {
    const setup = resolve({
      extra: [{ name: 'blocks', type: 'blocks', blocks: [], required: true }],
    })!();

    expect(setup).toMatchObject({ form: true, pickers: ['project'] });
  });

  it.each([
    ['a month', { admin: { date: { pickerAppearance: 'monthOnly' } } }],
    ['a time', { admin: { date: { pickerAppearance: 'timeOnly' } } }],
    ['a date with a timezone', { timezone: true }],
  ])('sends Enter to the form for %s, which the date menu cannot set', (_, options) => {
    const due = { name: 'due', required: true, type: 'date', ...options } as Field;

    expect(resolve({ extra: [due] })!()).toMatchObject({ form: true, pickers: ['project'] });
  });

  it('asks for no required field whose admin.condition hides it on the new record', () => {
    const bugOnly = { condition: (data: { kind?: string }) => data.kind === 'bug' };
    const extra: Field[] = [
      { name: 'kind', type: 'select', defaultValue: 'task', options: ['task', 'bug'] },
      { name: 'severity', type: 'select', options: ['minor'], required: true, admin: bugOnly },
      {
        name: 'steps',
        type: 'array',
        required: true,
        fields: [{ name: 'text', type: 'text' }],
        admin: bugOnly,
      },
      {
        type: 'row',
        admin: bugOnly,
        fields: [{ name: 'reproduced', type: 'text', required: true }],
      },
    ];

    expect(resolve({ extra })!()).toMatchObject({ form: false, pickers: ['project'] });
    expect(resolve({ extra, where: { kind: { equals: 'bug' } } })!()).toMatchObject({
      form: true,
      pickers: ['project', 'severity', 'reproduced'],
    });
  });

  it('reads a group field condition against the group values', () => {
    const extra: Field[] = [
      {
        name: 'meta',
        type: 'group',
        fields: [
          { name: 'kind', type: 'select', options: ['task', 'bug'] },
          {
            name: 'severity',
            type: 'select',
            options: ['minor'],
            required: true,
            admin: { condition: (_data, siblings: { kind?: string }) => siblings.kind === 'bug' },
          },
        ],
      },
    ];

    expect(resolve({ extra })!().pickers).toEqual(['project']);
    expect(resolve({ extra })!({ meta: { kind: 'bug' } }).pickers).toEqual([
      'project',
      'meta.severity',
    ]);
  });

  it('asks for a required field the No value group empties, even with a default', () => {
    const extra: Field[] = [
      {
        name: 'severity',
        type: 'select',
        options: ['minor'],
        required: true,
        defaultValue: 'minor',
      },
      { name: 'tags', type: 'select', hasMany: true, options: ['a'], required: true },
    ];

    expect(resolve({ extra })!({ severity: null }).pickers).toEqual(['project', 'severity']);
    expect(resolve({ extra })!({ tags: [] }).form).toBe(true);
  });

  it('keeps a required field whose condition throws', () => {
    const extra: Field[] = [
      {
        name: 'severity',
        type: 'select',
        options: ['minor'],
        required: true,
        admin: {
          condition: () => {
            throw new Error('broken condition');
          },
        },
      },
    ];

    expect(resolve({ extra })!().pickers).toEqual(['project', 'severity']);
  });

  it('keeps the pickers on fields that only have the read-only default Field', () => {
    const raw: Field[] = [
      { name: 'title', type: 'text', required: true },
      { name: 'project', type: 'relationship', relationTo: 'projects', required: true },
      { name: 'severity', type: 'select', options: ['minor', 'major'], required: true },
    ];

    const setup = (list: Field[]) =>
      resolveInlineAdd({
        canCreate: true,
        collectionConfig: { admin: { useAsTitle: 'title' }, fields: list, slug: 'tasks' } as never,
        enabled: true,
      })!();

    const sanitized = sanitizeVectorFields({ collection: 'tasks', fields: raw as never });

    expect(setup(raw)).toMatchObject({ form: false, pickers: ['project', 'severity'] });
    expect(setup(sanitized as Field[])).toMatchObject({
      form: false,
      pickers: ['project', 'severity'],
    });
  });
});
