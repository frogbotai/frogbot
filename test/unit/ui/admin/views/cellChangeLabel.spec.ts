import type { ClientField } from 'payload';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@payloadcms/ui', () => ({ toast: vi.fn(), useTranslation: vi.fn() }));

const { cellChangeLabel } =
  await import('../../../../../packages/ui/src/admin/views/List/cellEdit/cellChangeLabel.js');

const t = (key: string, vars?: Record<string, unknown>) =>
  ({
    'frogbot:toastChanged': `${String(vars?.field)} changed to ${String(vars?.value)}`,
    'frogbot:toastChecked': `${String(vars?.field)} checked`,
    'frogbot:toastCleared': `${String(vars?.field)} cleared`,
    'frogbot:toastFieldChanged': `${String(vars?.field)} changed`,
    'frogbot:toastUnchecked': `${String(vars?.field)} unchecked`,
  })[key] ?? key;

const label = (value: Record<string, string> | string) =>
  typeof value === 'string' ? value : (value.en ?? '');

const field = (value: object) => value as ClientField;

describe('cellChangeLabel', () => {
  it('names the select option the cell changed to', () => {
    const status = field({
      label: 'Status',
      name: 'status',
      options: [{ label: { en: 'Done' }, value: 'done' }, 'todo'],
      type: 'select',
    });

    expect(
      cellChangeLabel({ after: { status: 'done' }, field: status, label, path: 'status', t }),
    ).toBe('Status changed to Done');
    expect(
      cellChangeLabel({ after: { status: 'todo' }, field: status, label, path: 'status', t }),
    ).toBe('Status changed to todo');
  });

  it('says cleared when the cell is now empty', () => {
    const due = field({ name: 'due', type: 'date' });

    expect(cellChangeLabel({ after: { due: null }, field: due, label, path: 'due', t })).toBe(
      'Due cleared',
    );
  });

  it('says checked or unchecked for a checkbox, from a nested path', () => {
    const done = field({ label: 'Done', name: 'done', type: 'checkbox' });

    expect(
      cellChangeLabel({
        after: { meta: { done: true } },
        field: done,
        label,
        path: 'meta.done',
        t,
      }),
    ).toBe('Done checked');
    expect(
      cellChangeLabel({
        after: { meta: { done: false } },
        field: done,
        label,
        path: 'meta.done',
        t,
      }),
    ).toBe('Done unchecked');
  });

  it('says changed for any other field', () => {
    const title = field({ label: 'Title', name: 'title', type: 'text' });

    expect(
      cellChangeLabel({ after: { title: 'New' }, field: title, label, path: 'title', t }),
    ).toBe('Title changed');
  });
});
