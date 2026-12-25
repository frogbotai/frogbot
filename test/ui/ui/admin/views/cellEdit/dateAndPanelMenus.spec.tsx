import { render, screen } from '@testing-library/react';
import type { ClientField } from 'payload';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { menuKind } from '../../../../../../packages/ui/src/admin/views/List/cellEdit/cellEditorState';
import { isPanelMenuField } from '../../../../../../packages/ui/src/admin/views/panel/PanelMenuProperty.client';
import { RecordPanelProperties } from '../../../../../../packages/ui/src/admin/views/panel/RecordPanelProperties.client';

const mocks = vi.hoisted(() => {
  const state: {
    customField?: ReactNode;
    docPermissions: unknown;
    isTrashed: boolean;
    properties: Array<{ field: unknown; parentPath: string; path: string }>;
    value?: unknown;
  } = { docPermissions: { fields: true }, isTrashed: false, properties: [] };

  return state;
});

vi.mock('../../../../../../packages/ui/src/admin/fields/ReadOnly/index.client', () => ({
  ReadOnlyField: () => null,
}));

vi.mock('@payloadcms/ui', () => ({
  RenderCustomComponent: ({ Fallback }: { Fallback: ReactNode }) => Fallback,
  RenderFields: () => <div data-testid="render-fields" />,
  useConfig: () => ({ config: { admin: {} }, getEntityConfig: () => undefined }),
  useDocumentInfo: () => ({
    docPermissions: mocks.docPermissions,
    hasSavePermission: true,
    isTrashed: mocks.isTrashed,
  }),
  useField: () => ({ setValue: vi.fn(), value: mocks.value }),
  useFormFields: (select: (context: [Record<string, unknown>]) => unknown) =>
    select([{ status: { customComponents: { Field: mocks.customField }, value: mocks.value } }]),
  useOperation: () => 'update',
  usePreferences: () => ({
    getPreference: () => Promise.resolve(undefined),
    setPreference: vi.fn(),
  }),
  useTranslation: () => ({ i18n: { language: 'en' }, t: (key: string) => key }),
  withCondition: (Component: unknown) => Component,
}));

vi.mock('../../../../../../packages/ui/src/admin/views/panel/PanelConfig.client', () => ({
  usePanelLayout: () => ({
    autoRows: [],
    collectionConfig: { slug: 'tasks' },
    properties: mocks.properties,
    ranges: {},
  }),
}));

const date = (admin?: object, extra?: object) =>
  ({ name: 'due', type: 'date', admin, ...extra }) as ClientField;

const status = (admin?: object) =>
  ({ name: 'status', options: ['todo', 'done'], type: 'select', admin }) as ClientField;

beforeEach(() => {
  mocks.customField = undefined;
  mocks.docPermissions = { fields: true };
  mocks.isTrashed = false;
  mocks.value = undefined;
});

describe('which dates edit through the date menu', () => {
  it('takes day-only and day-and-time dates', () => {
    expect(menuKind(date())).toBe('date');
    expect(menuKind(date({ date: { pickerAppearance: 'dayOnly' } }))).toBe('date');
    expect(menuKind(date({ date: { pickerAppearance: 'dayAndTime' } }))).toBe('date');
    expect(isPanelMenuField(date({ date: { pickerAppearance: 'dayAndTime' } }))).toBe(true);
  });

  it("leaves time-only, month-only and timezone dates to Payload's picker", () => {
    for (const field of [
      date({ date: { pickerAppearance: 'timeOnly' } }),
      date({ date: { pickerAppearance: 'monthOnly' } }),
      date({ date: { pickerAppearance: 'dayAndTime' } }, { timezone: true }),
    ]) {
      expect(menuKind(field)).toBeUndefined();
      expect(isPanelMenuField(field)).toBe(false);
    }
  });
});

describe('panel menu properties', () => {
  const renderProperty = (field: ClientField) => {
    mocks.properties = [{ field, parentPath: '', path: 'status' }];
    mocks.value = 'todo';

    return render(<RecordPanelProperties />);
  };

  it('edits a select through the menu', () => {
    renderProperty(status());

    expect(screen.getByRole<HTMLButtonElement>('button').disabled).toBe(false);
  });

  it('keeps an admin.readOnly select read-only', () => {
    renderProperty(status({ readOnly: true }));

    expect(screen.getByRole<HTMLButtonElement>('button').disabled).toBe(true);
  });

  it('locks a select in a read-only panel, unless its own readOnly is false', () => {
    mocks.isTrashed = true;

    const { unmount } = renderProperty(status());

    expect(screen.getByRole<HTMLButtonElement>('button').disabled).toBe(true);

    unmount();
    renderProperty(status({ readOnly: false }));

    expect(screen.getByRole<HTMLButtonElement>('button').disabled).toBe(false);
  });

  it('keeps a select the person may not update read-only', () => {
    mocks.docPermissions = { fields: { status: { read: true, update: false } } };
    renderProperty(status());

    expect(screen.getByRole<HTMLButtonElement>('button').disabled).toBe(true);
  });

  it('hides a select the person may not read', () => {
    mocks.docPermissions = { fields: { status: { read: false, update: false } } };
    renderProperty(status());

    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByTestId('render-fields')).toBeNull();
  });

  it("leaves a select with a custom Field component to Payload's fields", () => {
    mocks.customField = <span>custom</span>;
    renderProperty(status());

    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByTestId('render-fields')).toBeTruthy();
  });

  it('shows a select without option colors as plain text', () => {
    renderProperty(status());

    expect(screen.getByRole('button').textContent).toBe('todo');
    expect(document.querySelector('.fb-option-pill')).toBeNull();
  });

  it('names an empty select with label: false by its field name, not "No false"', () => {
    mocks.properties = [
      {
        field: { label: false, name: 'nextStep', options: ['call'], type: 'select' },
        parentPath: '',
        path: 'status',
      },
    ];

    render(<RecordPanelProperties />);

    expect(screen.getByRole('button').textContent).toBe('No next step');
  });
});
