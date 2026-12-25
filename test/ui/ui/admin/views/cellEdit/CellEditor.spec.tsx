import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ClientField } from 'payload';
import type { KeyboardEvent, ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CellEditor } from '../../../../../../packages/ui/src/admin/views/List/cellEdit/CellEditor.client';
import { CellEditContext } from '../../../../../../packages/ui/src/admin/views/panel/recordPanelContext.client';
import type { RecordPanelCellEdit } from '../../../../../../packages/ui/src/admin/views/panel/types';

const mocks = vi.hoisted(() => ({ claims: new Set<string>(), modified: false }));

vi.mock('@payloadcms/ui', () => {
  const Pass = ({ children }: { children?: ReactNode }) => children;

  return {
    DocumentInfoProvider: Pass,
    Form: Pass,
    OperationProvider: Pass,
    RenderFields: () => (
      <input
        aria-label="custom"
        onKeyDown={(event: KeyboardEvent) => {
          if (mocks.claims.has(event.key)) event.preventDefault();
        }}
      />
    ),
    useAuth: () => ({ user: { id: 1 } }),
    usePreferences: () => ({ syncPreference: vi.fn() }),
    useConfig: () => ({
      config: { routes: { api: '/api' } },
      getEntityConfig: () => ({ slug: 'things' }),
    }),
    useField: () => ({ setValue: vi.fn(), value: 'high' }),
    useForm: () => ({
      getFields: () => ({ title: { initialValue: 'a', value: 'b' } }),
      setModified: vi.fn(),
      setSubmitted: vi.fn(),
      submit: () => new Promise(() => undefined),
      validateForm: () => Promise.resolve(true),
    }),
    useFormInitializing: () => false,
    useFormFields: () => undefined,
    useFormModified: () => mocks.modified,
    useLocale: () => ({ code: 'en' }),
    useServerFunctions: () => ({ getFormState: () => Promise.resolve({ state: {} }) }),
    useTranslation: () => ({ i18n: { language: 'en-US' }, t: (key: string) => key }),
  };
});

vi.mock('../../../../../../packages/ui/src/admin/views/List/cellEdit/CellPopover.client', () => ({
  CellPopover: ({ children }: { children: ReactNode }) => <div role="dialog">{children}</div>,
}));

const field = { name: 'title', type: 'text' } as ClientField;

const priority = {
  name: 'priority',
  options: ['low', 'high'],
  required: true,
  type: 'select',
} as ClientField;

async function renderEditor({
  initialText,
  menu,
  values,
}: { initialText?: string; menu?: boolean; values?: Record<string, unknown> } = {}) {
  const handleRef: { current: RecordPanelCellEdit | null } = { current: null };
  const onDone = vi.fn();
  const onSaved = vi.fn();
  const table = document.createElement('table');
  const row = table.insertRow();

  document.body.append(table);

  const editor = (settling: boolean) => (
    <CellEditor
      collectionSlug="things"
      field={menu ? priority : field}
      handleRef={handleRef}
      id="1"
      initialText={initialText}
      onDone={onDone}
      onSaved={onSaved}
      parentPath=""
      path={menu ? 'priority' : 'title'}
      permissions={undefined}
      settling={settling}
      values={values}
    />
  );

  const { rerender } = render(editor(false), { container: row.insertCell() });

  return {
    handleRef,
    settle: (settling: boolean) => rerender(editor(settling)),
    input: menu ? await screen.findByRole('combobox') : await screen.findByLabelText('custom'),
    onDone,
    onSaved,
  };
}

describe('CellEditor keys', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(new Response(JSON.stringify({ id: 1, title: 'a' }), { status: 200 })),
      ),
    );
  });

  afterEach(() => {
    mocks.claims.clear();
    mocks.modified = false;
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  it('opens from the row at once, but still primes the record preferences so the form never fetches them', async () => {
    await renderEditor({ values: { title: 'a' } });

    await waitFor(() =>
      expect(fetch).toHaveBeenCalledWith(
        '/api/payload-preferences/collection-things-1',
        expect.objectContaining({ credentials: 'include' }),
      ),
    );

    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('cancels on Esc', async () => {
    const { input, onDone } = await renderEditor();

    fireEvent.keyDown(input, { key: 'Escape' });

    expect(onDone).toHaveBeenCalledWith('cancel');
  });

  it('closes an open menu on Esc before it cancels', async () => {
    const { input, onDone } = await renderEditor();
    const menu = document.createElement('div');

    menu.className = 'rs__menu';
    document.body.append(menu);
    fireEvent.keyDown(input, { key: 'Escape' });

    expect(onDone).not.toHaveBeenCalled();
  });

  it('saves on Enter', async () => {
    const { input, onDone } = await renderEditor();

    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(onDone).toHaveBeenCalledWith('saved'));
  });

  it('takes the caret again when its cell reopens before the saved row arrives', async () => {
    const { input, settle } = await renderEditor();

    settle(true);
    input.blur();
    settle(false);

    expect(document.activeElement).toBe(input);
  });

  it('leaves Enter to a control that prevents it', async () => {
    mocks.claims.add('Enter');
    const { input, onDone } = await renderEditor();

    fireEvent.keyDown(input, { key: 'Enter' });
    await Promise.resolve();

    expect(onDone).not.toHaveBeenCalled();
  });

  it('closes a menu started by typing when Enter picks the value the cell already has', async () => {
    const { input, onDone } = await renderEditor({ initialText: 'hi', menu: true });

    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(onDone).toHaveBeenCalledWith('saved'));
  });

  it('saves with its own PATCH, so a form still busy from an offline edit cannot hold the save', async () => {
    mocks.modified = true;

    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init?: RequestInit) =>
        Promise.resolve(
          new Response(JSON.stringify(init?.method === 'PATCH' ? { doc: { title: 'b' } } : {}), {
            status: 200,
          }),
        ),
      ),
    );

    const { input, onDone, onSaved } = await renderEditor();

    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(onDone).toHaveBeenCalledWith('saved'));

    const patch = vi.mocked(fetch).mock.calls.find(([, init]) => init?.method === 'PATCH');

    expect(patch?.[0]).toBe('/api/things/1?depth=0&locale=en');
    expect((patch?.[1]?.body as FormData).get('_payload')).toBe('{"title":"b"}');
    expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ after: { title: 'b' } }));
  });
});

describe('CellEditor pending save', () => {
  afterEach(() => {
    mocks.modified = false;
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  const patches = () => vi.mocked(fetch).mock.calls.filter(([, init]) => init?.method === 'PATCH');

  it('registers itself as the open cell edit, and clears it when it closes', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response('{}', { status: 200 }))),
    );

    const setCellEdit = vi.fn();
    const handleRef: { current: RecordPanelCellEdit | null } = { current: null };
    const table = document.createElement('table');

    document.body.append(table);

    const { unmount } = render(
      <CellEditContext value={{ cellEditPending: () => false, setCellEdit }}>
        <CellEditor
          collectionSlug="things"
          field={field}
          handleRef={handleRef}
          id="1"
          onDone={vi.fn()}
          onSaved={vi.fn()}
          parentPath=""
          path="title"
          permissions={undefined}
        />
      </CellEditContext>,
      { container: table.insertRow().insertCell() },
    );

    await waitFor(() => expect(handleRef.current).not.toBeNull());

    expect(setCellEdit).toHaveBeenLastCalledWith(handleRef.current);

    unmount();

    expect(setCellEdit).toHaveBeenLastCalledWith(undefined);
  });

  it('is not pending while unmodified', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response('{}', { status: 200 }))),
    );

    const { handleRef } = await renderEditor();

    await waitFor(() => expect(handleRef.current).not.toBeNull());

    expect(handleRef.current!.pending()).toBe(false);
  });

  it('is pending while modified, and not once the save lands, so a second commit sends nothing', async () => {
    mocks.modified = true;

    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init?: RequestInit) =>
        Promise.resolve(
          new Response(JSON.stringify(init?.method === 'PATCH' ? { doc: { title: 'b' } } : {}), {
            status: 200,
          }),
        ),
      ),
    );

    const { handleRef } = await renderEditor();

    await waitFor(() => expect(handleRef.current?.pending()).toBe(true));

    await expect(handleRef.current!.commit()).resolves.toBe(true);
    expect(handleRef.current!.pending()).toBe(false);
    await expect(handleRef.current!.commit()).resolves.toBe(true);
    expect(patches()).toHaveLength(1);
  });

  it('stays pending with its error when the save fails', async () => {
    mocks.modified = true;

    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init?: RequestInit) =>
        init?.method === 'PATCH'
          ? Promise.reject(new TypeError('Failed to fetch'))
          : Promise.resolve(new Response('{}', { status: 200 })),
      ),
    );

    const { handleRef, input, settle } = await renderEditor();

    await waitFor(() => expect(handleRef.current?.pending()).toBe(true));

    await expect(handleRef.current!.commit()).resolves.toBe(false);
    expect(handleRef.current!.pending()).toBe(true);

    settle(true);
    settle(false);

    expect(input.closest('td')?.hasAttribute('data-cell-error')).toBe(true);
    expect((await screen.findByRole('dialog')).textContent).toContain("couldn't reach the server");
  });
});
