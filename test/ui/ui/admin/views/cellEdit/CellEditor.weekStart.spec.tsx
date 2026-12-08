import { render, waitFor } from '@testing-library/react';
import type { ClientField } from 'payload';
import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';

const rendered = vi.hoisted(() => ({ fields: [] as ClientField[][] }));

vi.mock('@payloadcms/ui', () => {
  const Pass = ({ children }: { children?: ReactNode }) => children;

  return {
    DocumentInfoProvider: Pass,
    Form: Pass,
    OperationProvider: Pass,
    RenderFields: ({ fields }: { fields: ClientField[] }) => {
      rendered.fields.push(fields);

      return <input aria-label="date" />;
    },
    useAuth: () => ({ user: { id: 1 } }),
    useConfig: () => ({
      config: {
        admin: { custom: { frogbot: { dateFormatSet: false, weekStartsOn: 1 } } },
        routes: { api: '/api' },
      },
      getEntityConfig: () => ({ slug: 'tasks' }),
    }),
    useForm: () => ({ submit: vi.fn(() => Promise.resolve()) }),
    useFormFields: () => undefined,
    useFormInitializing: () => false,
    useFormModified: () => false,
    useLocale: () => ({ code: 'en' }),
    useServerFunctions: () => ({ getFormState: () => Promise.resolve({ state: {} }) }),
    useTranslation: () => ({ i18n: { language: 'en-US' } }),
  };
});

const { CellEditor } =
  await import('../../../../../../packages/ui/src/admin/views/List/cellEdit/CellEditor.client');

it('opens the list cell date picker on admin.weekStartsOn', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(new Response(JSON.stringify({ id: 1 }), { status: 200 }))),
  );

  const table = document.createElement('table');
  document.body.append(table);

  render(
    <CellEditor
      collectionSlug="tasks"
      field={{ name: 'dueDate', type: 'date' }}
      handleRef={{ current: null }}
      id="1"
      onDone={() => undefined}
      onSaved={() => undefined}
      parentPath=""
      path="dueDate"
      permissions={undefined}
    />,
    { container: table.insertRow().insertCell() },
  );

  await waitFor(() => expect(rendered.fields.length).toBeGreaterThan(0));
  const field = rendered.fields.at(-1)?.[0];
  const date = (field?.type === 'date' ? field.admin?.date : undefined) as
    { overrides?: { calendarStartDay?: number } } | undefined;

  expect(date?.overrides?.calendarStartDay).toBe(1);
});
