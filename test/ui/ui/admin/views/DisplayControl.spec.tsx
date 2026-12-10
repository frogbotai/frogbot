import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  moveColumn: vi.fn(),
  onDragEnd: undefined as
    undefined | ((event: { moveFromIndex: number; moveToIndex: number }) => void),
  toggleColumn: vi.fn(),
}));

const column = (accessor: string, active: boolean, field: Record<string, unknown> = {}) => ({
  accessor,
  active,
  field: { label: accessor.toUpperCase(), name: accessor, type: 'text', ...field },
});

vi.mock('@payloadcms/ui', () => ({
  DraggableSortable: ({
    children,
    ids,
    onDragEnd,
  }: {
    children: ReactNode;
    ids: string[];
    onDragEnd: typeof mocks.onDragEnd;
  }) => {
    mocks.onDragEnd = onDragEnd;

    return <div data-ids={ids.join(',')}>{children}</div>;
  },
  PopupList: {
    CheckboxGroup: ({ children }: { children: ReactNode }) => <div>{children}</div>,
    CheckboxGroupItem: ({
      active,
      children,
      onClick,
    }: {
      active: boolean;
      children: ReactNode;
      onClick: () => void;
    }) => (
      <button aria-checked={active} onClick={onClick} role="menuitemcheckbox" type="button">
        {children}
      </button>
    ),
  },
  useDraggableSortable: () => ({
    attributes: {},
    listeners: {},
    setActivatorNodeRef: () => {},
    setNodeRef: () => {},
    transform: '',
  }),
  useTableColumns: () => ({
    columns: [
      column('id', true),
      column('title', true),
      column('secret', true, { hidden: true }),
      column('status', false),
      column('due', true),
    ],
    moveColumn: mocks.moveColumn,
    toggleColumn: mocks.toggleColumn,
  }),
  useTranslation: () => ({
    i18n: { language: 'en', t: (key: string) => key },
    t: (key: string) => key,
  }),
}));

const { DisplayColumns } =
  await import('../../../../../packages/ui/src/admin/views/controls/DisplayControl.client.js');

beforeEach(() => {
  mocks.moveColumn.mockClear();
  mocks.toggleColumn.mockClear();
});

describe('DisplayColumns', () => {
  it('lists the columns a person can show, in order, and turns one on or off', () => {
    const { container } = render(<DisplayColumns />);

    expect(screen.getAllByRole('menuitemcheckbox').map((item) => item.textContent)).toEqual([
      'TITLE',
      'STATUS',
      'DUE',
    ]);
    expect(container.querySelector('[data-ids]')?.getAttribute('data-ids')).toBe(
      'title,status,due',
    );
    expect(screen.getByLabelText('general:dragToReorder: DUE')).not.toBeNull();

    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'STATUS' }));

    expect(mocks.toggleColumn).toHaveBeenCalledWith('status');
  });

  it("moves a dragged column to its place in the view's whole column list", () => {
    render(<DisplayColumns />);

    mocks.onDragEnd?.({ moveFromIndex: 2, moveToIndex: 0 });

    expect(mocks.moveColumn).toHaveBeenCalledWith({ fromIndex: 4, toIndex: 1 });

    mocks.onDragEnd?.({ moveFromIndex: 1, moveToIndex: 1 });

    expect(mocks.moveColumn).toHaveBeenCalledTimes(1);
  });
});
