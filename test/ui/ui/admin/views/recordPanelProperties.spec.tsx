import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Row = {
  field: { admin?: { placeholder?: string }; label?: string; name: string; type: string };
  parentPath: string;
  path: string;
};

const mocks = vi.hoisted(() => ({
  fields: {} as Record<string, { valid?: boolean }>,
  rows: undefined as Row[] | undefined,
  setPreference: vi.fn(),
}));

const rows: Row[] = Array.from({ length: 12 }, (_, index) => {
  const name = `f${index + 1}`;

  return { field: { name, type: 'text' }, parentPath: '', path: name };
});

vi.mock('@payloadcms/ui', () => ({
  RenderFields: ({
    fields,
  }: {
    fields: Array<{ admin?: { placeholder?: string }; name: string }>;
  }) => (
    <div data-placeholder={fields[0].admin?.placeholder} data-testid="row">
      {fields[0].name}
    </div>
  ),
  useConfig: () => ({ getEntityConfig: () => undefined }),
  useDocumentInfo: () => ({ docPermissions: { fields: true }, hasSavePermission: true }),
  useFormFields: (selector: (state: [Record<string, unknown>]) => unknown) =>
    selector([mocks.fields]),
  useOperation: () => 'update',
  usePreferences: () => ({
    getPreference: () => Promise.resolve(undefined),
    setPreference: mocks.setPreference,
  }),
  useTranslation: () => ({ i18n: { language: 'en', t: (key: string) => key } }),
  withCondition: (Component: unknown) => Component,
}));

vi.mock('../../../../../packages/ui/src/admin/views/panel/PanelConfig.client.js', () => ({
  usePanelLayout: () => ({
    autoRows: mocks.rows ?? rows,
    collectionConfig: { slug: 'todos' },
    properties: [],
    ranges: {},
  }),
}));

vi.mock(
  '../../../../../packages/ui/src/admin/fields/RecordDate/useRecordDateField.client.js',
  () => ({
    useRecordDateField: (field: unknown) => field,
  }),
);

const { RecordPanelProperties } =
  await import('../../../../../packages/ui/src/admin/views/panel/RecordPanelProperties.client.js');

const shown = () => screen.getAllByTestId('row').map((row) => row.textContent);

beforeEach(() => {
  mocks.fields = {};
  mocks.rows = undefined;
  mocks.setPreference.mockReset();
});

describe('RecordPanelProperties', () => {
  it('keeps a hidden row open after the error that opened it is fixed', () => {
    mocks.fields = { f10: { valid: false } };
    const { rerender } = render(<RecordPanelProperties />);

    expect(shown()).toContain('f10');

    mocks.fields = { f10: { valid: true } };
    rerender(<RecordPanelProperties />);

    expect(shown()).toContain('f10');
    expect(screen.getByRole('button', { name: 'frogbot:panelFewerFields' })).toBeTruthy();
    expect(mocks.setPreference).not.toHaveBeenCalled();
  });

  it('keeps the extra rows behind the toggle without an error', () => {
    render(<RecordPanelProperties />);

    expect(shown()).toHaveLength(8);
  });

  it('gives an empty relationship row "No <label>" unless the field has its own placeholder', () => {
    mocks.rows = [
      {
        field: { label: 'Deal', name: 'deal', type: 'relationship' },
        parentPath: '',
        path: 'deal',
      },
      {
        field: { admin: { placeholder: 'Pick a contact' }, name: 'contact', type: 'relationship' },
        parentPath: '',
        path: 'contact',
      },
      { field: { name: 'notes', type: 'text' }, parentPath: '', path: 'notes' },
    ];

    render(<RecordPanelProperties />);

    expect(screen.getAllByTestId('row').map((row) => row.getAttribute('data-placeholder'))).toEqual(
      ['No deal', 'Pick a contact', null],
    );
  });
});
