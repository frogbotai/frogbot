import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  dragging: undefined as string | undefined,
  moveColumn: vi.fn(),
  onDragEnd: undefined as
    undefined | ((event: { moveFromIndex: number; moveToIndex: number }) => void),
  renderDragOverlay: undefined as undefined | ((id: string) => ReactNode),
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
    renderDragOverlay,
  }: {
    children: ReactNode;
    ids: string[];
    onDragEnd: typeof mocks.onDragEnd;
    renderDragOverlay: typeof mocks.renderDragOverlay;
  }) => {
    mocks.onDragEnd = onDragEnd;
    mocks.renderDragOverlay = renderDragOverlay;

    return (
      <div data-ids={ids.join(',')}>
        {children}
        {mocks.dragging ? (
          <div data-testid="overlay">{renderDragOverlay?.(mocks.dragging)}</div>
        ) : null}
      </div>
    );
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
      onClick?: () => void;
    }) => (
      <button aria-checked={active} onClick={onClick} role="menuitemcheckbox" type="button">
        {children}
      </button>
    ),
  },
  useDraggableSortable: ({ id }: { id: string }) => ({
    attributes: { role: 'button', tabIndex: 0 },
    isDragging: id === mocks.dragging,
    listeners: {},
    setActivatorNodeRef: () => {},
    setNodeRef: () => {},
    transform: mocks.dragging ? 'translate3d(0px, 32px, 0)' : undefined,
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

const { DisplayColumnList, DisplayColumns } =
  await import('../../../../../packages/ui/src/admin/views/controls/DisplayControl.client.js');

beforeEach(() => {
  mocks.dragging = undefined;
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

  it('drags by a six-dot grip, not a list icon', () => {
    render(<DisplayColumns />);

    const grip = screen.getByLabelText('general:dragToReorder: DUE');

    expect(grip.getAttribute('role')).toBe('button');
    expect(grip.getAttribute('tabindex')).toBe('0');
    expect(grip.querySelector('svg')?.getAttribute('class')).toContain('grip-vertical');
    expect(grip.querySelectorAll('svg path')).toHaveLength(6);
  });
});

describe('DisplayColumnList', () => {
  const items = [
    { accessor: 'title', active: true, label: 'Title' },
    { accessor: 'status', active: false, label: 'Status' },
    { accessor: 'due', active: true, label: 'Due' },
  ];

  const list = (props: Partial<Parameters<typeof DisplayColumnList>[0]> = {}) => (
    <DisplayColumnList
      dragLabel="Drag to reorder"
      items={items}
      onMove={vi.fn()}
      onToggle={vi.fn()}
      {...props}
    />
  );

  it('renders from plain items and reports moves by their place in the list', () => {
    const onMove = vi.fn();
    const onToggle = vi.fn();

    render(list({ onMove, onToggle }));

    mocks.onDragEnd?.({ moveFromIndex: 2, moveToIndex: 0 });
    mocks.onDragEnd?.({ moveFromIndex: 1, moveToIndex: 1 });
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Due' }));

    expect(onMove.mock.calls).toEqual([[{ fromIndex: 2, toIndex: 0 }]]);
    expect(onToggle).toHaveBeenCalledWith('due');
  });

  it('leaves an empty placeholder in the moving slot and one inert copy under the pointer', () => {
    const onToggle = vi.fn();

    mocks.dragging = 'status';

    const { container } = render(list({ onToggle }));

    const placeholder = container.querySelector<HTMLElement>('.fb-display__column--placeholder');

    expect(container.querySelectorAll('.fb-display__column--placeholder')).toHaveLength(1);
    expect(placeholder?.textContent).toBe('Status');
    expect(placeholder?.style.transform).toBe('translate3d(0px, 32px, 0)');

    const overlay = screen.getByTestId('overlay').firstElementChild as HTMLElement;

    expect(overlay.className).toBe('fb-display__column fb-display__column--overlay');
    expect(overlay.getAttribute('aria-hidden')).toBe('true');
    expect(overlay.hasAttribute('inert')).toBe(true);
    expect(overlay.textContent).toBe('Status');
    expect(screen.getAllByRole('menuitemcheckbox', { name: 'Status' })).toHaveLength(1);

    fireEvent.click(overlay.querySelector('button')!);

    expect(onToggle).not.toHaveBeenCalled();
    expect(mocks.renderDragOverlay?.('missing')).toBeNull();
  });
});
