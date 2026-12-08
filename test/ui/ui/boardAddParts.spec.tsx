import { act, fireEvent, render, renderHook } from '@testing-library/react';
import type { ClientField } from 'payload';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { buildInlinePickers } from '../../../packages/ui/src/admin/views/Board/inlinePickers.client';
import { useBoardTotals } from '../../../packages/ui/src/admin/views/Board/useBoardTotals';
import { InlineAddCard } from '../../../packages/ui/src/board/InlineAddCard';
import { useBoard } from '../../../packages/ui/src/board/useBoard';
import { Board } from '../../../packages/ui/src/index';

type Row = { id: string; status?: string };

const columns = [
  { key: 'done', kind: 'option' as const, label: 'Done', value: 'done' },
  { key: 'backlog', kind: 'option' as const, label: 'Backlog', value: 'backlog' },
];

const i18n = { fallbackLanguage: 'en', language: 'en', t: (key: string) => key } as never;

describe('inline pickers (213)', () => {
  it('draws a picker for a required field inside a named tab', () => {
    const fields = [
      { name: 'title', type: 'text' },
      {
        type: 'tabs',
        tabs: [{ name: 'details', fields: [{ name: 'code', type: 'text', required: true }] }],
      },
    ] as unknown as ClientField[];

    const pickers = buildInlinePickers({
      fields,
      i18n,
      onChange: () => undefined,
      paths: ['details.code'],
      values: {},
    });

    expect(pickers.map(({ path }) => path)).toEqual(['details.code']);
  });
});

describe('column totals (215)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('keeps two totals of one field with different operations apart', async () => {
    const fetch = vi.fn(() => Promise.resolve(new Response(JSON.stringify({ groups: [] }))));

    vi.stubGlobal('fetch', fetch);
    const { result } = renderHook(() =>
      useBoardTotals({ api: '/api', collectionSlug: 'deals', groupBy: 'stage', where: undefined }),
    );

    act(() => {
      result.current.register('amount', 'sum');
      result.current.register('amount', 'avg');
    });

    await act(() => result.current.refresh());

    const values = Object.values(
      JSON.parse(String((fetch.mock.calls.at(-1) as unknown as [string, RequestInit])[1].body))
        .values,
    );

    expect(values).toContainEqual({ sum: 'amount' });
    expect(values).toContainEqual({ avg: 'amount' });
  });
});

describe('blocked columns (223)', () => {
  it('ignores a drop onto a card inside the blocked column', async () => {
    const onMove = vi.fn();
    const { result } = renderHook(() =>
      useBoard<Row>({
        blocked: { '': 'Status is required' },
        columns,
        getId: (row) => row.id,
        groupBy: (row) => row.status,
        onMove,
        rows: [{ id: 'a', status: 'done' }, { id: 'loose' }],
      }),
    );

    await result.current.handlers.onDragEnd({
      active: { id: 'a', rect: { current: { initial: null, translated: null } } },
      over: { data: { current: {} }, id: 'loose' },
    } as never);

    expect(onMove).not.toHaveBeenCalled();
  });
});

describe('header "+" and menu (214, 215)', () => {
  it('expands a collapsed strip before adding at the top', () => {
    const onAdd = vi.fn();
    const onColumnStateChange = vi.fn();
    const { getByRole } = render(
      <Board<Row>
        columnState={{ collapsed: ['done'], hidden: [] }}
        columns={columns}
        getId={(row) => row.id}
        groupBy={(row) => row.status}
        onAdd={onAdd}
        onColumnStateChange={onColumnStateChange}
        renderCard={(row) => row.id}
        rows={[]}
      />,
    );

    fireEvent.click(getByRole('button', { name: 'Add to Done' }));

    expect(onColumnStateChange).toHaveBeenCalledWith({ collapsed: [], hidden: [] });
    expect(onAdd).toHaveBeenCalledWith('done');
  });
});

describe('InlineAddCard keys (213)', () => {
  const renderCard = (value: string, extra: Partial<Parameters<typeof InlineAddCard>[0]> = {}) => {
    const props = { onCancel: vi.fn(), onChange: vi.fn(), onSubmit: vi.fn(), value, ...extra };
    const view = render(<InlineAddCard {...props} />);

    return { ...props, view };
  };

  it('keeps the draft on Backspace in an empty picker input', () => {
    const card = renderCard('Ship it', {
      pickers: [
        {
          error: 'Add a code',
          input: <input aria-label="Code" />,
          label: 'Code',
          path: 'code',
          set: false,
        },
      ],
    });

    fireEvent.keyDown(card.view.getByRole('textbox', { name: 'Code' }), { key: 'Backspace' });

    expect(card.onCancel).not.toHaveBeenCalled();
  });

  it('lets Enter on "Open form" and "Discard" act as the button, not as a resubmit', () => {
    const onOpenForm = vi.fn();
    const card = renderCard('Ship it', { error: 'Owner is required', onOpenForm });

    const open = card.view.getByRole('button', { name: 'Open form' });
    const discard = card.view.getByRole('button', { name: 'Discard' });

    open.focus();
    const openEvent = fireEvent.keyDown(open, { key: 'Enter' });
    discard.focus();
    const discardEvent = fireEvent.keyDown(discard, { key: 'Enter' });

    expect(card.onSubmit).not.toHaveBeenCalled();
    expect(openEvent).toBe(true);
    expect(discardEvent).toBe(true);
  });
});
