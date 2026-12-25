import { act, fireEvent, render, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { useRef } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  docInfo: {} as Record<string, unknown>,
  mostRecentUpdate: undefined as Record<string, unknown> | undefined,
  openModal: vi.fn(),
  save: vi.fn(),
  search: new URLSearchParams(),
  serverFunction: vi.fn(),
  setValue: vi.fn(),
  t: (key: string) => key,
  value: '',
}));

vi.mock('@payloadcms/ui', () => ({
  useAuth: () => ({ permissions: { collections: {} } }),
  ConfirmationModal: () => null,
  LoadingOverlay: () => null,
  toast: { error: vi.fn() },
  useConfig: () => ({
    config: { routes: { admin: '/admin', api: '/api' } },
    getEntityConfig: () => ({
      admin: { custom: { frogbot: { panel: { width: 560 }, views: [] } }, useAsTitle: 'title' },
      fields: [{ name: 'title', type: 'text' }],
      labels: { singular: 'Task' },
      slug: 'tasks',
    }),
  }),
  useDocumentEvents: () => ({ mostRecentUpdate: mocks.mostRecentUpdate }),
  useDocumentInfo: () => mocks.docInfo,
  useFormInitializing: () => false,
  useField: () => ({ setValue: mocks.setValue, value: mocks.value }),
  useModal: () => ({ closeModal: vi.fn(), modalState: {}, openModal: mocks.openModal }),
  usePreferences: () => ({
    getPreference: () => Promise.resolve(undefined),
    setPreference: vi.fn(),
  }),
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => mocks.search,
  useServerFunctions: () => ({ serverFunction: mocks.serverFunction }),
  useTranslation: () => ({ i18n: { language: 'en', t: mocks.t }, t: mocks.t }),
}));

vi.mock('../../../../../packages/ui/src/admin/views/panel/PanelConfig.client.js', () => ({
  PanelConfig: ({ children }: { children: ReactNode }) => <>{children}</>,
  usePanelLayout: () => ({
    collectionConfig: { fields: [{ name: 'title', type: 'text' }], labels: { singular: 'Task' } },
    properties: [],
    titlePath: 'title',
  }),
}));

const { RecordPanelProvider } =
  await import('../../../../../packages/ui/src/admin/views/panel/RecordPanelProvider.client.js');

const { useRecordPanel } =
  await import('../../../../../packages/ui/src/admin/views/panel/recordPanelContext.client.js');

const { toggleRecord } =
  await import('../../../../../packages/ui/src/admin/views/panel/panelNavigation.js');

const { RecordPanel } =
  await import('../../../../../packages/ui/src/admin/views/panel/RecordPanel.client.js');

const { RecordPanelTitle } =
  await import('../../../../../packages/ui/src/admin/views/panel/RecordPanelTitle.client.js');

let panel: ReturnType<typeof useRecordPanel>;
let seenModes: string[] = [];

function Tree({ children }: { children?: ReactNode }) {
  const ref = useRef<HTMLElement>(null);

  function Capture() {
    panel = useRecordPanel();
    if (seenModes.at(-1) !== panel.state.mode) seenModes.push(panel.state.mode);

    return null;
  }

  return (
    <RecordPanelProvider collectionSlug="tasks">
      <main ref={ref}>
        <Capture />
        {children}
        <RecordPanel viewRef={ref} />
      </main>
    </RecordPanelProvider>
  );
}

const Form = (
  <form>
    <RecordPanelTitle />
    <button id="action-save" onClick={() => mocks.save()} type="button" />
  </form>
);

function SelectLike({ expanded = false }: { expanded?: boolean }) {
  return (
    <input
      aria-expanded={expanded}
      role="combobox"
      aria-controls="status-menu"
      aria-haspopup="true"
      id="status"
      onKeyDown={(event) => {
        if (event.key === 'Escape') event.preventDefault();
      }}
    />
  );
}

const SelectForm = (
  <form>
    <RecordPanelTitle />
    <SelectLike />
  </form>
);

const OpenSelectForm = (
  <form>
    <RecordPanelTitle />
    <SelectLike expanded />
  </form>
);

function runTimers(run: () => void) {
  vi.useFakeTimers();
  run();

  act(() => {
    vi.runOnlyPendingTimers();
  });

  vi.useRealTimers();
}

const title = () => document.querySelector<HTMLTextAreaElement>('.fb-record-panel-title__input');
const aside = () => document.querySelector<HTMLElement>('aside.fb-record-panel');

async function openRecord(id = '1') {
  mocks.docInfo = { hasSavePermission: true, id };
  act(() => panel.open(id));
  await waitFor(() => expect(title()).not.toBeNull());
}

beforeEach(() => {
  window.history.replaceState(null, '', '/admin/collections/tasks');
  mocks.docInfo = { hasSavePermission: true };
  mocks.mostRecentUpdate = undefined;
  mocks.openModal.mockReset();
  seenModes = [];
  mocks.search = new URLSearchParams();
  mocks.save.mockReset();
  mocks.setValue.mockReset();
  mocks.value = '';
  mocks.serverFunction.mockReset();
  mocks.serverFunction.mockResolvedValue({ data: {}, Panel: Form });

  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve({ json: () => Promise.resolve({ id: 1 }), ok: true })),
  );
});

describe('Esc in the record panel', () => {
  it('leaves the field first, keeping the panel open and focusing the panel', async () => {
    render(<Tree />);
    await openRecord();
    title()!.focus();

    vi.useFakeTimers();
    fireEvent.keyDown(title()!, { key: 'Escape' });

    act(() => {
      vi.runOnlyPendingTimers();
    });

    vi.useRealTimers();

    expect(panel.openId).toBe('1');
    expect(document.activeElement).toBe(aside());
    expect(aside()!.tabIndex).toBe(-1);
  });

  it('closes the panel on the second Esc', async () => {
    render(<Tree />);
    await openRecord();
    title()!.focus();

    fireEvent.keyDown(title()!, { key: 'Escape' });
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });

    await waitFor(() => expect(panel.openId).toBeUndefined());
  });

  it('leaves Esc in a field of the view to that field', async () => {
    render(
      <Tree>
        <input id="cell-editor" />
      </Tree>,
    );

    await openRecord();
    const input = document.getElementById('cell-editor')!;
    input.focus();

    vi.useFakeTimers();
    fireEvent.keyDown(input, { key: 'Escape' });

    act(() => {
      vi.runOnlyPendingTimers();
    });

    vi.useRealTimers();

    expect(panel.openId).toBe('1');
    expect(document.activeElement).toBe(input);
  });

  it('leaves a select whose own handler takes Esc, then closes on the second Esc', async () => {
    mocks.serverFunction.mockResolvedValue({ data: {}, Panel: SelectForm });
    render(<Tree />);
    await openRecord();
    const input = document.getElementById('status') as HTMLInputElement;
    act(() => input.focus());

    runTimers(() => fireEvent.keyDown(input, { key: 'Escape' }));

    expect(panel.openId).toBe('1');
    expect(document.activeElement).toBe(aside());

    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    await waitFor(() => expect(panel.openId).toBeUndefined());
  });

  it('leaves Esc that closes an open select menu to the select', async () => {
    mocks.serverFunction.mockResolvedValue({ data: {}, Panel: OpenSelectForm });
    render(<Tree />);
    await openRecord();
    const input = document.getElementById('status') as HTMLInputElement;
    act(() => input.focus());

    runTimers(() => fireEvent.keyDown(input, { key: 'Escape' }));

    expect(panel.openId).toBe('1');
    expect(document.activeElement).toBe(input);
  });

  it('leaves Esc to an open date picker', async () => {
    render(
      <Tree>
        <div className="react-datepicker-popper" />
      </Tree>,
    );

    await openRecord();
    aside()!.focus();

    vi.useFakeTimers();
    fireEvent.keyDown(aside()!, { key: 'Escape' });

    act(() => {
      vi.runOnlyPendingTimers();
    });

    vi.useRealTimers();

    expect(panel.openId).toBe('1');
  });
});

describe('title focus', () => {
  it('focuses the title of a new record, with the caret at the end', async () => {
    mocks.value = 'Standup';
    render(<Tree />);

    act(() => panel.create({ title: 'Standup' }));
    await waitFor(() => expect(title()).not.toBeNull());

    expect(document.activeElement).toBe(title());
    expect(title()!.selectionStart).toBe('Standup'.length);
  });

  it('keeps keys typed while the create form loads', async () => {
    let resolve: (value: unknown) => void = () => {};

    mocks.serverFunction.mockReturnValue(new Promise((done) => (resolve = done)));
    render(<Tree />);

    act(() => panel.create());
    fireEvent.keyDown(document.body, { key: 'S' });
    fireEvent.keyDown(document.body, { key: 'u' });
    fireEvent.keyDown(document.body, { key: 'p' });

    resolve({ data: {}, Panel: Form });
    await waitFor(() => expect(title()).not.toBeNull());

    expect(mocks.setValue).toHaveBeenCalledWith('Sup');
    expect(document.activeElement).toBe(title());
  });

  it('saves a new record on Enter, and blurs an existing one', async () => {
    render(<Tree />);
    act(() => panel.create());
    await waitFor(() => expect(title()).not.toBeNull());

    fireEvent.keyDown(title()!, { key: 'Enter' });

    expect(mocks.save).toHaveBeenCalledTimes(1);

    await openRecord('2');
    title()!.focus();
    fireEvent.keyDown(title()!, { key: 'Enter' });

    expect(mocks.save).toHaveBeenCalledTimes(1);
    expect(document.activeElement).not.toBe(title());
  });

  it('keeps the title focused after a new record saves', async () => {
    const { rerender } = render(<Tree />);
    act(() => panel.create());
    await waitFor(() => expect(document.activeElement).toBe(title()));

    mocks.docInfo = { hasSavePermission: true, id: '7' };
    mocks.mostRecentUpdate = { doc: { id: 7 }, entitySlug: 'tasks', id: 7, operation: 'create' };
    rerender(<Tree />);

    await waitFor(() => expect(panel.openId).toBe('7'));
    await waitFor(() => expect(document.activeElement).toBe(title()));
  });

  it('selects the title on a double click, whether the record was open or not', async () => {
    mocks.value = 'Budget feature';
    render(<Tree />);
    mocks.docInfo = { hasSavePermission: true, id: '3' };

    act(() => toggleRecord(panel, '3', { detail: 1 }));
    act(() => toggleRecord(panel, '3', { detail: 2 }));
    await waitFor(() => expect(document.activeElement).toBe(title()));

    expect(panel.openId).toBe('3');
    expect(title()!.selectionStart).toBe(0);
    expect(title()!.selectionEnd).toBe('Budget feature'.length);
  });

  it('keeps the record open on a double click of the open record, even with unsaved edits', async () => {
    mocks.value = 'Budget feature';
    render(<Tree />);
    await openRecord('3');
    act(() => panel.setForm({ modified: true, title: 'Budget feature' }));
    seenModes = [];

    runTimers(() => {
      act(() => toggleRecord(panel, '3', { detail: 1 }));
      act(() => toggleRecord(panel, '3', { detail: 2 }));
    });

    await waitFor(() => expect(document.activeElement).toBe(title()));

    expect(mocks.openModal).not.toHaveBeenCalled();
    expect(panel.openId).toBe('3');
    expect(seenModes).not.toContain('closed');
  });

  it('closes the open record on a single click once the double-click window passes', async () => {
    render(<Tree />);
    await openRecord('3');

    runTimers(() => {
      act(() => toggleRecord(panel, '3', { detail: 1 }));

      expect(panel.openId).toBe('3');
    });

    await waitFor(() => expect(panel.openId).toBeUndefined());
  });

  it('keeps every key typed from the panel while a new record loads, r included', async () => {
    render(<Tree />);
    await openRecord('1');
    aside()!.focus();
    let resolve: (value: unknown) => void = () => {};

    mocks.serverFunction.mockReturnValue(new Promise((done) => (resolve = done)));
    act(() => panel.create(undefined, { from: 'panel' }));

    for (const key of 'Write report') fireEvent.keyDown(document.activeElement!, { key });

    mocks.docInfo = { hasSavePermission: true };
    resolve({ data: {}, Panel: Form });

    await waitFor(() => expect(document.activeElement).toBe(title()));

    expect(mocks.setValue).toHaveBeenCalledWith('Write report');
  });

  it('focuses the title on r or F2 with focus on the panel', async () => {
    render(<Tree />);
    await openRecord();
    aside()!.focus();

    fireEvent.keyDown(aside()!, { key: 'r' });

    await waitFor(() => expect(document.activeElement).toBe(title()));

    aside()!.focus();
    fireEvent.keyDown(aside()!, { key: 'F2' });

    await waitFor(() => expect(document.activeElement).toBe(title()));
  });
});
