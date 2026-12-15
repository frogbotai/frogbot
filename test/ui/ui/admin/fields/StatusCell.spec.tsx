import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ClientField, DefaultCellComponentProps } from 'payload';
import { afterEach, describe, expect, it, vi } from 'vitest';

const english: Record<string, string> = {
  'version:changed': 'Changed',
  'version:draft': 'Draft',
  'version:draftHasPublishedVersion': 'Draft (has published version)',
  'version:previouslyPublished': 'Previously Published',
  'version:published': 'Published',
};

vi.mock('@payloadcms/ui', () => ({
  DefaultCell: () => <span data-testid="default-cell" />,
  useConfig: () => ({ config: {}, getEntityConfig: () => undefined }),
  useAuth: () => ({ permissions: {} }),
  useLocale: () => ({}),
  useTranslation: () => ({ i18n: { language: 'en' }, t: (key: string) => english[key] ?? key }),
  withCondition: <T,>(Component: T) => Component,
}));

const { FieldCell } =
  await import('../../../../../packages/ui/src/admin/fields/FieldCell/index.client.js');

const statusField = {
  name: '_status',
  type: 'select',
  options: [
    { label: 'Draft', value: 'draft' },
    { label: 'Published', value: 'published' },
    { label: 'Draft (has published version)', value: 'changed' },
  ],
} as ClientField;

function renderStatus(cellData: unknown) {
  const props: DefaultCellComponentProps = {
    cellData,
    collectionSlug: 'posts',
    field: statusField,
    rowData: { id: 1 },
  };

  return render(<FieldCell {...props} />).container.querySelector<HTMLElement>('.fb-status-cell');
}

function clipLabels(clipped: boolean) {
  vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(clipped ? 120 : 60);
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(80);
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('the _status cell', () => {
  it('names unpublished edits to a live record Changed and keeps the full meaning', async () => {
    const badge = renderStatus('changed');

    expect(badge?.querySelector('[aria-hidden]')?.textContent).toBe('Changed');
    expect(badge?.textContent).toContain('Draft (has published version)');
    expect(badge?.className).toContain('status-cell--changed');
    expect(badge?.hasAttribute('title')).toBe(false);

    clipLabels(false);
    await userEvent.hover(badge!);

    expect((await screen.findByRole('tooltip')).textContent).toContain(
      'Draft (has published version)',
    );
  });

  it.each([
    ['draft', 'Draft', 'draft'],
    ['published', 'Published', 'published'],
    ['previouslyPublished', 'Previously Published', 'previously-published'],
  ])('shows %s as %s with no hidden text', (value, label, modifier) => {
    const badge = renderStatus(value);

    expect(badge?.textContent).toBe(label);
    expect(badge?.hasAttribute('title')).toBe(false);
    expect(badge?.className).toContain(`status-cell--${modifier}`);
  });

  it('shows no tooltip on a label that fits', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    clipLabels(false);

    await userEvent
      .setup({ advanceTimers: vi.advanceTimersByTime })
      .hover(renderStatus('published')!);

    await act(() => vi.advanceTimersByTimeAsync(1000));

    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('shows the whole label in a tooltip when the column cuts it off', async () => {
    clipLabels(true);
    await userEvent.hover(renderStatus('published')!);

    expect((await screen.findByRole('tooltip')).textContent).toContain('Published');
  });

  it('shows a status it does not know as it is', () => {
    const badge = renderStatus('scheduled');

    expect(badge?.textContent).toBe('scheduled');
    expect(badge?.className).toContain('status-cell--draft');
  });

  it('renders nothing without a status', () => {
    expect(renderStatus(null)).toBeNull();
    expect(renderStatus('')).toBeNull();
  });
});
