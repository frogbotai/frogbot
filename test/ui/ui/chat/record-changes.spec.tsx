import { fireEvent, render, screen, within } from '@testing-library/react';
import type { UIMessage } from 'ai';
import { afterEach, describe, expect, it } from 'vitest';

import { MessageParts } from '../../../../packages/ui/src/chat/message-parts';
import { ChatProvider } from '../../../../packages/ui/src/chat/provider';
import type { RecordChange } from '../../../../packages/ui/src/chat/record-changes';

type Part = UIMessage['parts'][number];

const adapter = { loadManifest: () => new Promise(() => undefined) } as never;

const call = (toolCallId: string, output: unknown = { docs: [], errors: [] }): Part => ({
  type: 'tool-update_records',
  toolCallId,
  state: 'output-available',
  input: { collection: 'deals', id: 1, data: { stage: 'proposal' } },
  output,
});

const change = (data: Partial<RecordChange> & Pick<RecordChange, 'id' | 'title'>): Part => ({
  type: 'data-record-change',
  id: `call-1:deals:${data.id}`,
  data: { toolCallId: 'call-1', collection: 'deals', status: 'saved', fields: [], ...data },
});

const harbor = change({
  id: 1,
  title: 'Harbor renewal',
  fields: [
    { path: 'closeDate', label: 'Close date', before: 'Dec 16, 2026', after: 'Dec 18, 2026' },
    { path: 'stage', label: 'Stage', before: 'Qualified', after: 'Proposal' },
    { path: 'coOwner', label: 'Co-owner', before: 'Dana Ruiz', after: null },
    { path: 'margin', label: 'Margin' },
  ],
});

const batch: Part[] = [
  call('call-1', { docs: [{ id: 1, status: 'saved', changed: { stage: 'proposal' } }] }),
  harbor,
  change({
    id: 2,
    title: 'Birch expansion',
    status: 'draft',
    fields: [{ path: 'amount', label: 'Amount', before: '$40,000', after: '$55,000' }],
  }),
  change({ id: 3, title: 'Cedar pilot', status: 'unchanged' }),
  change({ id: 4, title: 'Aspen renewal', status: 'failed', message: 'You can’t update this.' }),
  { type: 'text', text: 'Done.' },
];

function renderParts(parts: Part[], href = true) {
  return render(
    <ChatProvider
      adapter={adapter}
      sourceHref={
        href ? ({ collection, id }) => `/admin/collections/${collection}/${id}` : undefined
      }
    >
      <MessageParts id="m1" role="assistant" parts={parts} />
    </ChatProvider>,
  );
}

function openCard() {
  fireEvent.click(screen.getByRole('button', { name: /update_records/ }));
}

const scrollHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollHeight');

function mockClipping() {
  Object.defineProperty(HTMLElement.prototype, 'scrollHeight', {
    configurable: true,
    get(this: HTMLElement) {
      return this.classList.contains('fb-record-change__value--clipped') &&
        (this.textContent?.length ?? 0) > 40
        ? 200
        : 0;
    },
  });
}

afterEach(() => {
  if (scrollHeight) Object.defineProperty(HTMLElement.prototype, 'scrollHeight', scrollHeight);
});

describe('record change card', () => {
  it('starts collapsed with the counts of each status', () => {
    renderParts(batch);

    const header = screen.getByRole('button', { name: /update_records/ });

    expect(header.textContent).toContain('1 saved · 1 draft · 1 unchanged · 1 failed');
    expect(header.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText('Harbor renewal')).toBeNull();
  });

  it('opens to a Field, Before, After table per record, in place of the JSON', () => {
    const { container } = renderParts(batch);

    openCard();

    const harborGroup = screen.getByRole('region', { name: /Harbor renewal/ });
    const table = within(harborGroup).getByRole('table');

    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((cell) => cell.textContent),
    ).toEqual(['Field', 'Before', 'After']);

    const stage = within(table).getByRole('row', { name: /Stage/ });

    expect(stage.querySelector('del')?.textContent).toBe('Qualified');
    expect(stage.querySelector('ins')?.textContent).toBe('Proposal');
    expect(container.querySelector('.fb-tool-part__content')).toBeNull();
    expect(container.textContent).not.toContain('"changed"');
  });

  it('shows a cleared value struck through with nothing after, and an unreadable one as Can’t view', () => {
    renderParts(batch);
    openCard();

    const coOwner = screen.getByRole('row', { name: /Co-owner/ });

    expect(coOwner.querySelector('del')?.textContent).toBe('Dana Ruiz');
    expect(coOwner.querySelector('ins')).toBeNull();
    expect(screen.getByRole('row', { name: /Margin/ }).textContent).toContain('Can\u0027t view');
  });

  it('labels each status and shows a failed record’s message in place of values', () => {
    renderParts(batch);
    openCard();

    expect(
      within(screen.getByRole('region', { name: /Birch/ })).getByText('Draft saved'),
    ).toBeTruthy();

    const cedar = screen.getByRole('region', { name: /Cedar pilot/ });

    expect(within(cedar).getByText('Unchanged')).toBeTruthy();
    expect(within(cedar).queryByRole('table')).toBeNull();

    const aspen = screen.getByRole('region', { name: /Aspen renewal/ });

    expect(within(aspen).getByText('Failed')).toBeTruthy();
    expect(within(aspen).getByText('You can’t update this.')).toBeTruthy();
    expect(within(aspen).queryByRole('table')).toBeNull();
  });

  it('links each record’s heading to its edit page', () => {
    renderParts(batch);
    openCard();

    expect(screen.getByRole('link', { name: 'Harbor renewal' }).getAttribute('href')).toBe(
      '/admin/collections/deals/1',
    );
  });

  it('shows a record the viewer can no longer read as No longer available, without a link', () => {
    renderParts([call('call-1'), change({ id: 9, title: '9', unavailable: true, fields: [] })]);
    openCard();

    const group = screen.getByRole('region', { name: /9/ });

    expect(within(group).getByText('No longer available')).toBeTruthy();
    expect(within(group).queryByRole('link')).toBeNull();
  });

  it('shows a field the viewer can no longer read as Can’t view', () => {
    renderParts([
      call('call-1'),
      change({ id: 1, title: 'Harbor', fields: [{ path: 'notes', label: 'Notes', denied: true }] }),
    ]);

    openCard();

    expect(screen.getByRole('row', { name: /Notes/ }).textContent).toContain('Can\u0027t view');
  });

  it('clips a long value and toggles it with an accessible button', () => {
    mockClipping();

    renderParts([
      call('call-1'),
      change({
        id: 1,
        title: 'Harbor',
        fields: [
          {
            path: 'notes',
            label: 'Notes',
            before: 'Waiting on procurement.',
            after: 'Procurement signed off on the three-year term. Legal wants the addendum.',
          },
        ],
      }),
    ]);

    openCard();

    const toggle = screen.getByRole('button', { name: 'Show all' });
    const value = document.getElementById(toggle.getAttribute('aria-controls') ?? '');

    expect(screen.getAllByRole('button', { name: 'Show all' })).toHaveLength(1);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(value?.className).toContain('fb-record-change__value--clipped');

    fireEvent.click(toggle);

    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(toggle.textContent).toBe('Show less');
    expect(value?.className).not.toContain('fb-record-change__value--clipped');
  });

  it('shows each call’s own changes on its own card', () => {
    renderParts([
      call('call-1'),
      change({
        id: 1,
        title: 'Harbor',
        fields: [{ path: 'closeDate', label: 'Close date', before: 'Dec 16', after: 'Dec 17' }],
      }),
      call('call-2'),
      {
        type: 'data-record-change',
        id: 'call-2:deals:1',
        data: {
          toolCallId: 'call-2',
          collection: 'deals',
          id: 1,
          title: 'Harbor',
          status: 'saved',
          fields: [{ path: 'closeDate', label: 'Close date', before: 'Dec 17', after: 'Dec 18' }],
        },
      },
    ]);

    const cards = screen.getAllByRole('button', { name: /update_records/ });

    cards.forEach((card) => fireEvent.click(card));

    const rows = screen.getAllByRole('row', { name: /Close date/ });

    expect(rows.map((row) => row.textContent)).toEqual([
      'Close dateDec 16Dec 17',
      'Close dateDec 17Dec 18',
    ]);
  });

  it('skips a change part whose values are not text, and keeps the JSON card', () => {
    const { container } = renderParts([
      call('call-1'),
      change({
        id: 1,
        title: 'Harbor',
        fields: [{ path: 'x', label: 'X', before: { a: 1 } as never, after: 'b' }],
      }),
      change({ id: 2, title: 'Aspen', status: 'failed', message: { a: 1 } as never }),
    ]);

    fireEvent.click(screen.getByRole('button', { name: /update_records/ }));

    expect(container.querySelector('.fb-record-change')).toBeNull();
    expect(container.querySelector('.fb-tool-part__content')).not.toBeNull();
  });

  it('keeps the JSON card for a tool call without changes', () => {
    const { container } = renderParts([
      {
        type: 'tool-find_records',
        toolCallId: 'call-9',
        state: 'output-available',
        input: { collection: 'deals' },
        output: { docs: [{ id: 1 }] },
      },
    ]);

    fireEvent.click(screen.getByRole('button', { name: /find_records/ }));

    expect(container.querySelectorAll('.fb-tool-part__content')).toHaveLength(2);
    expect(container.querySelector('.fb-record-change')).toBeNull();
  });

  it('keeps the approval card, with no values, for a call awaiting approval', () => {
    const { container } = renderParts([
      {
        type: 'tool-update_records',
        toolCallId: 'call-1',
        state: 'approval-requested',
        input: { collection: 'deals', id: 1, data: { stage: 'proposal' } },
        approval: { id: 'a1' },
      },
    ]);

    expect(container.querySelector('.fb-record-change')).toBeNull();
    expect(container.textContent).not.toMatch(/saved|Before/);
  });
});
