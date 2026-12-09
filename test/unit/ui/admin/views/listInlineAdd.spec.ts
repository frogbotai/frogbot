import type { Field } from 'payload';
import { describe, expect, it } from 'vitest';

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
});
