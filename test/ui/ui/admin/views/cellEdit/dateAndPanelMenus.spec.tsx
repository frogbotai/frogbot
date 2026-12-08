import { render, screen } from '@testing-library/react';
import type { ClientField, DefaultCellComponentProps } from 'payload';
import type { ReactNode } from 'react';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { ShortDateCell } from '../../../../../../packages/ui/src/admin/fields/ShortDateCell/index.client';
import { menuKind } from '../../../../../../packages/ui/src/admin/views/List/cellEdit/cellEditorState';
import { DateMenu } from '../../../../../../packages/ui/src/admin/views/List/cellEdit/DateMenu.client';
import { isPanelMenuField } from '../../../../../../packages/ui/src/admin/views/panel/PanelMenuProperty.client';
import { RecordPanelProperties } from '../../../../../../packages/ui/src/admin/views/panel/RecordPanelProperties.client';

const mocks = vi.hoisted(() => {
  const zone = process.env.TZ;

  process.env.TZ = 'Pacific/Kiritimati';

  const state: {
    customField?: ReactNode;
    docPermissions: unknown;
    properties: Array<{ field: unknown; parentPath: string; path: string }>;
    value?: unknown;
    zone?: string;
  } = { docPermissions: { fields: true }, properties: [], zone };

  return state;
});

vi.mock('@payloadcms/ui', () => ({
  DefaultCell: ({ cellData }: { cellData: string }) => <span>{cellData}</span>,
  RenderFields: () => <div data-testid="render-fields" />,
  useDocumentInfo: () => ({
    docPermissions: mocks.docPermissions,
    hasSavePermission: true,
    isTrashed: false,
  }),
  useField: () => ({ setValue: vi.fn(), value: mocks.value }),
  useFormFields: (select: (context: [Record<string, unknown>]) => unknown) =>
    select([{ status: { customComponents: { Field: mocks.customField }, value: mocks.value } }]),
  useOperation: () => 'update',
  useTranslation: () => ({ i18n: { language: 'en' }, t: (key: string) => key }),
  withCondition: (Component: unknown) => Component,
}));

vi.mock('../../../../../../packages/ui/src/admin/views/panel/PanelConfig.client', () => ({
  usePanelLayout: () => ({ collectionConfig: { slug: 'tasks' }, properties: mocks.properties }),
}));

const date = (admin?: object, extra?: object) =>
  ({ name: 'due', type: 'date', admin, ...extra }) as ClientField;

const status = (admin?: object) =>
  ({ name: 'status', options: ['todo', 'done'], type: 'select', admin }) as ClientField;

afterAll(() => {
  if (mocks.zone === undefined) delete process.env.TZ;
  else process.env.TZ = mocks.zone;
});

beforeEach(() => {
  mocks.customField = undefined;
  mocks.docPermissions = { fields: true };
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

describe('day-only dates east of UTC+12', () => {
  it('runs in a zone where noon UTC is already the next day', () => {
    expect(new Date('2026-12-09T12:00:00.000Z').getDate()).toBe(10);
  });

  it('shows the stored day in the cell', () => {
    render(
      <ShortDateCell
        {...({
          cellData: '2026-12-09T12:00:00.000Z',
          field: date(),
          rowData: {},
        } as unknown as DefaultCellComponentProps)}
      />,
    );

    expect(screen.getByText(/^Dec 9/)).toBeTruthy();
  });

  it('shows the stored day in the menu just after a pick', () => {
    mocks.value = '2026-12-09T12:00:00.000Z';

    const { container } = render(
      <DateMenu cell={null} field={date()} onPick={vi.fn()} path="due" settling />,
    );

    expect(container.textContent).toMatch(/^Dec 9/);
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
});
