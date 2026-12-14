import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Row = {
  field: Record<string, unknown> & { name: string; type: string };
  parentPath: string;
  path: string;
};

const mocks = vi.hoisted(() => ({
  fields: {} as Record<string, { valid?: boolean }>,
  language: 'en',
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
  useTranslation: () => ({
    i18n: { fallbackLanguage: 'en', language: mocks.language, t: (key: string) => key },
  }),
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

vi.mock('../../../../../packages/ui/src/admin/fields/ReadOnly/index.client.js', () => ({
  ReadOnlyField: ({
    field,
    readOnly,
  }: {
    field: { admin?: { placeholder?: string }; name: string };
    readOnly: boolean;
  }) => (
    <div data-placeholder={field.admin?.placeholder} data-read-only={readOnly} data-testid="row">
      {field.name}
    </div>
  ),
}));

const { RecordPanelProperties } =
  await import('../../../../../packages/ui/src/admin/views/panel/RecordPanelProperties.client.js');

const shown = () => screen.getAllByTestId('row').map((row) => row.textContent);
const placeholders = () =>
  screen.getAllByTestId('row').map((row) => row.getAttribute('data-placeholder'));

beforeEach(() => {
  mocks.fields = {};
  mocks.language = 'en';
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
      ['No deal', 'Pick a contact', 'No notes'],
    );
  });

  it('never reads "No false" for a relationship whose label is false', () => {
    mocks.rows = [
      {
        field: { label: false, name: 'dealOwner', relationTo: 'deals', type: 'relationship' },
        parentPath: '',
        path: 'dealOwner',
      },
    ];

    render(<RecordPanelProperties />);

    expect(placeholders()).toEqual(['No deal owner']);
  });

  it('gives an empty hasMany select without colors "No <label>"', () => {
    mocks.rows = [
      {
        field: {
          hasMany: true,
          label: 'Tags',
          name: 'tags',
          options: [
            { label: 'Urgent', value: 'urgent' },
            { label: 'Later', value: 'later' },
          ],
          type: 'select',
        },
        parentPath: '',
        path: 'tags',
      },
    ];

    render(<RecordPanelProperties />);

    expect(placeholders()).toEqual(['No tags']);
  });

  it('gives empty text, email and number rows "No <label>", and leaves checkbox and upload rows without one', () => {
    mocks.rows = [
      {
        field: { label: 'Job Title', name: 'jobTitle', type: 'text' },
        parentPath: '',
        path: 'jobTitle',
      },
      { field: { label: 'Email', name: 'email', type: 'email' }, parentPath: '', path: 'email' },
      {
        field: { label: 'Employees', name: 'employees', type: 'number' },
        parentPath: '',
        path: 'employees',
      },
      {
        field: { label: 'Urgent', name: 'urgent', type: 'checkbox' },
        parentPath: '',
        path: 'urgent',
      },
      {
        field: { label: 'File', name: 'file', relationTo: ['media', 'docs'], type: 'upload' },
        parentPath: '',
        path: 'file',
      },
    ];

    render(<RecordPanelProperties />);

    expect(placeholders()).toEqual(['No job title', 'No email', 'No employees', null, null]);
  });

  it('uses the label in the current language for an i18n label object', () => {
    mocks.language = 'de';

    mocks.rows = [
      {
        field: {
          label: { de: 'Vertrag', en: 'Deal' },
          name: 'deal',
          relationTo: 'deals',
          type: 'relationship',
        },
        parentPath: '',
        path: 'deal',
      },
    ];

    render(<RecordPanelProperties />);

    expect(placeholders()).toEqual(['No vertrag']);
  });

  it('renders the read-only default itself, with the panel placeholder, not the form state Field', () => {
    mocks.rows = [
      {
        field: {
          admin: { custom: { frogbot: { readOnlyField: true } }, readOnly: true },
          label: 'Deal',
          name: 'deal',
          type: 'relationship',
        },
        parentPath: '',
        path: 'deal',
      },
    ];

    mocks.fields = { deal: { customComponents: { Field: <span>server</span> } } } as never;

    render(<RecordPanelProperties />);

    expect(placeholders()).toEqual(['No deal']);
    expect(screen.getByTestId('row').getAttribute('data-read-only')).toBe('true');
  });
});
