import { render } from '@testing-library/react';
import type { ClientField, DefaultCellComponentProps } from 'payload';
import { describe, expect, it, vi } from 'vitest';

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

describe('the _status cell', () => {
  it('names unpublished edits to a live record Changed and keeps the full meaning', () => {
    const badge = renderStatus('changed');

    expect(badge?.querySelector('[aria-hidden]')?.textContent).toBe('Changed');
    expect(badge?.title).toBe('Draft (has published version)');
    expect(badge?.textContent).toContain('Draft (has published version)');
    expect(badge?.className).toContain('status-cell--changed');
  });

  it.each([
    ['draft', 'Draft', 'draft'],
    ['published', 'Published', 'published'],
    ['previouslyPublished', 'Previously Published', 'previously-published'],
  ])('shows %s as %s with no hidden text', (value, label, modifier) => {
    const badge = renderStatus(value);

    expect(badge?.textContent).toBe(label);
    expect(badge?.title).toBe(label);
    expect(badge?.className).toContain(`status-cell--${modifier}`);
  });

  it('renders nothing without a status', () => {
    expect(renderStatus(null)).toBeNull();
  });
});
