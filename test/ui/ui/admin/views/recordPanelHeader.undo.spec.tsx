import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Answer = { body: unknown; status: number };

const mocks = vi.hoisted(() => ({
  deleteAllowed: true,
  guardBlocks: false,
  panel: {
    guard: undefined as unknown as (
      action: () => void,
      options?: { record?: number | string },
    ) => void,
    notify: undefined as unknown as (...args: unknown[]) => void,
    switchTo: undefined as unknown as (...args: unknown[]) => void,
  },
  submit: undefined as unknown as (...args: unknown[]) => Promise<unknown>,
  toast: undefined as unknown as ((...args: unknown[]) => void) & {
    dismiss: (...args: unknown[]) => void;
    error: (...args: unknown[]) => void;
    success: (...args: unknown[]) => void;
  },
  trash: false,
  trashAllowed: true,
  useAsDone: undefined as string | undefined,
}));

mocks.toast = Object.assign(vi.fn(), { dismiss: vi.fn(), error: vi.fn(), success: vi.fn() });
mocks.panel.switchTo = vi.fn();
mocks.panel.notify = vi.fn();
mocks.submit = vi.fn(() => Promise.resolve());

mocks.panel.guard = vi.fn((action: () => void) => {
  if (!mocks.guardBlocks) action();
});

const t = (key: string, vars?: Record<string, unknown>) =>
  vars?.object ? `${key}(${String(vars.object)})` : key;

vi.mock('@payloadcms/ui', () => ({
  Button: ({ children }: { children: unknown }) => (
    <button type="button">{children as never}</button>
  ),
  ConfirmationModal: ({
    body,
    confirmLabel,
    onConfirm,
  }: {
    body: unknown;
    confirmLabel: string;
    onConfirm: () => void;
  }) => (
    <div data-confirm-label={confirmLabel} data-testid="confirm-delete">
      {body as never}
      <button onClick={onConfirm} type="button">
        confirm-delete
      </button>
    </div>
  ),
  toast: mocks.toast,
  useAuth: () => ({ permissions: { collections: { tasks: { create: true } } } }),
  useConfig: () => ({
    config: { admin: {}, routes: { admin: '/admin', api: '/api' } },
    getEntityConfig: () => ({
      admin: { custom: { frogbot: { useAsDone: mocks.useAsDone } }, useAsTitle: 'title' },
      fields: [{ name: 'title', type: 'text' }],
      labels: { plural: 'Tasks', singular: 'Task' },
      slug: 'tasks',
      trash: mocks.trash,
    }),
  }),
  useDocumentInfo: () => ({
    collectionSlug: 'tasks',
    hasDeletePermission: mocks.deleteAllowed,
    hasSavePermission: true,
    hasTrashPermission: mocks.trashAllowed || undefined,
    id: 9,
  }),
  useDocumentTitle: () => ({ title: 'Budget' }),
  useField: () => ({ setValue: vi.fn(), value: false }),
  useForm: () => ({ submit: mocks.submit }),
  useFormFields: (selector: (state: [Record<string, { value: unknown }>]) => unknown) =>
    selector([{}]),
  useFormBackgroundProcessing: () => false,
  useFormModified: () => false,
  useFormProcessing: () => false,
  useLivePreviewContext: () => ({ isLivePreviewEnabled: false, isLivePreviewing: false }),
  useLocale: () => undefined,
  useModal: () => ({ closeModal: vi.fn(), openModal: vi.fn() }),
  useTranslation: () => ({ i18n: { language: 'en', t }, t }),
}));

vi.mock('../../../../../packages/ui/src/admin/views/panel/PanelConfig.client.js', () => ({
  usePanelLayout: () => ({ titlePath: 'title' }),
}));

vi.mock('../../../../../packages/ui/src/admin/views/panel/recordPanelContext.client.js', () => ({
  useRecordPanel: () => ({
    back: vi.fn(),
    close: vi.fn(),
    collectionSlug: 'tasks',
    create: vi.fn(),
    embedded: false,
    expand: vi.fn(),
    guard: mocks.panel.guard,
    notify: mocks.panel.notify,
    open: vi.fn(),
    reload: vi.fn(),
    reset: vi.fn(),
    switchTo: mocks.panel.switchTo,
  }),
}));

const { RecordPanelHeader } =
  await import('../../../../../packages/ui/src/admin/views/panel/RecordPanelHeader.client.js');

let answer: (url: string, init?: RequestInit) => Answer;
let calls: { method: string; url: string }[];
let toastTimers: number[];

beforeEach(() => {
  mocks.deleteAllowed = true;
  mocks.guardBlocks = false;
  mocks.trash = false;
  mocks.trashAllowed = true;
  mocks.useAsDone = undefined;
  calls = [];
  toastTimers = [];

  const setTimer = window.setTimeout.bind(window);

  vi.spyOn(window, 'setTimeout').mockImplementation(((run: () => void, ms?: number) => {
    const timer = setTimer(run, ms);

    toastTimers.push(timer);

    return timer;
  }) as typeof window.setTimeout);

  answer = (url, init) =>
    init?.method === 'POST' && url.includes('/duplicate')
      ? { body: { doc: { id: 77 } }, status: 201 }
      : { body: { doc: { id: 77 } }, status: 200 };

  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      calls.push({ method: init?.method ?? 'GET', url });

      const { body, status } = answer(url, init);

      return Promise.resolve(Response.json(body, { status }));
    }),
  );
});

afterEach(() => {
  vi.mocked(window.setTimeout).mockRestore();

  for (const timer of toastTimers) window.clearTimeout(timer);

  vi.unstubAllGlobals();
  vi.mocked(mocks.toast).mockClear();
  vi.mocked(mocks.toast.error).mockClear();
  vi.mocked(mocks.panel.switchTo).mockClear();
  vi.mocked(mocks.panel.guard).mockClear();
  vi.mocked(mocks.submit).mockClear();
});

async function choose(item: string) {
  const user = userEvent.setup();

  render(<RecordPanelHeader />);
  await user.click(screen.getByRole('button', { name: 'general:moreOptions' }));
  await user.click(await screen.findByRole('menuitem', { name: item }));
}

const undoToasts = () =>
  vi
    .mocked(mocks.toast)
    .mock.calls.filter(
      ([, options]) => (options as { className?: string })?.className === 'fb-undo-toast',
    );

function lastUndo(): () => void {
  const call = undoToasts().at(-1);
  const { action } = call![1] as { action: ReactElement<{ onUndo: () => void }> };

  return action.props.onUndo;
}

const forbidden = (): Answer => ({
  body: { errors: [{ message: 'You are not allowed to perform this action.' }] },
  status: 403,
});

describe('record panel header undo and errors', () => {
  it('a 403 on duplicate says "no access", not the server message', async () => {
    answer = forbidden;
    await choose('general:duplicate');

    await waitFor(() => expect(mocks.toast.error).toHaveBeenCalled());

    expect(vi.mocked(mocks.toast.error).mock.calls[0][0]).toMatch(
      /^.rogbot:toastNoAccess\(task\)$/,
    );
  });

  it('a 403 on a permanent delete says "no access", not the server message', async () => {
    answer = forbidden;

    const user = userEvent.setup();

    render(<RecordPanelHeader />);
    await user.click(screen.getByRole('button', { name: 'confirm-delete' }));

    await waitFor(() => expect(mocks.toast.error).toHaveBeenCalled());

    expect(vi.mocked(mocks.toast.error).mock.calls[0][0]).toMatch(
      /^.rogbot:toastNoAccess\(task\)$/,
    );
  });

  it('a trash collection the user may not trash deletes permanently, after asking', async () => {
    mocks.trash = true;
    mocks.trashAllowed = false;

    const user = userEvent.setup();

    render(<RecordPanelHeader />);
    await user.click(screen.getByRole('button', { name: 'general:moreOptions' }));
    await user.click(await screen.findByRole('menuitem', { name: 'general:permanentlyDelete' }));

    expect(calls).toEqual([]);

    await user.click(screen.getByRole('button', { name: 'confirm-delete' }));

    await waitFor(() => expect(calls).toEqual([{ method: 'DELETE', url: '/api/tasks/9' }]));
  });

  it('a collection without trash asks with the permanent wording, like bulk delete', () => {
    render(<RecordPanelHeader />);

    const modal = screen.getByTestId('confirm-delete');

    expect(modal.textContent).toContain('general:aboutToPermanentlyDelete');
    expect(modal.dataset.confirmLabel).toBe('general:delete');
  });

  it('a trash collection the user may not trash names the permanent delete on its button', () => {
    mocks.trash = true;
    mocks.trashAllowed = false;

    render(<RecordPanelHeader />);

    const modal = screen.getByTestId('confirm-delete');

    expect(modal.textContent).toContain('general:aboutToPermanentlyDelete');
    expect(modal.dataset.confirmLabel).toBe('general:permanentlyDelete');
  });

  it('a duplicate the user may not delete offers no Undo the server would refuse', async () => {
    mocks.deleteAllowed = false;
    mocks.trash = true;
    mocks.trashAllowed = false;

    await choose('general:duplicate');
    await waitFor(() => expect(mocks.panel.switchTo).toHaveBeenCalledWith(77));

    expect(undoToasts()).toEqual([]);
  });

  it('a trash collection the user may trash moves the record to the trash without asking', async () => {
    mocks.trash = true;

    await choose('general:delete');

    expect(screen.queryByRole('button', { name: 'confirm-delete' })).toBeNull();

    await waitFor(() => expect(calls.map(({ method }) => method)).toEqual(['PATCH']));
  });

  it('Undo of a duplicate asks before switching away from unsaved edits', async () => {
    await choose('general:duplicate');
    await waitFor(() => expect(mocks.panel.switchTo).toHaveBeenCalledWith(77));

    mocks.guardBlocks = true;
    act(() => lastUndo()());

    await waitFor(() =>
      expect(mocks.panel.guard).toHaveBeenLastCalledWith(expect.any(Function), { record: 77 }),
    );

    expect(mocks.panel.switchTo).toHaveBeenCalledTimes(1);
  });

  it('Undo of a duplicate deletes the copy when the user may not trash it', async () => {
    mocks.trash = true;
    mocks.trashAllowed = false;

    await choose('general:duplicate');
    await waitFor(() => expect(mocks.panel.switchTo).toHaveBeenCalledWith(77));

    calls = [];
    act(() => lastUndo()());

    await waitFor(() => expect(calls).toEqual([{ method: 'DELETE', url: '/api/tasks/77' }]));
  });

  it('Undo of a duplicate trashes the copy when the user may', async () => {
    mocks.trash = true;

    await choose('general:duplicate');
    await waitFor(() => expect(mocks.panel.switchTo).toHaveBeenCalledWith(77));

    calls = [];
    act(() => lastUndo()());

    await waitFor(() => expect(calls.map(({ method }) => method)).toEqual(['PATCH']));
  });

  it('Undo of a duplicate switches back only while the panel still shows the copy', async () => {
    await choose('general:duplicate');
    await waitFor(() => expect(mocks.panel.switchTo).toHaveBeenCalledWith(77));

    act(() => lastUndo()());
    await waitFor(() => expect(mocks.panel.switchTo).toHaveBeenCalledTimes(2));

    expect(mocks.panel.switchTo).toHaveBeenLastCalledWith(9, { from: 77 });
  });

  it('Mark complete offers Undo once its save lands, and Undo saves the task back open', async () => {
    mocks.useAsDone = 'completed';
    let land = (_result: unknown) => {};

    vi.mocked(mocks.submit).mockImplementationOnce(
      () => new Promise((resolve) => (land = resolve)),
    );

    const user = userEvent.setup();

    render(<RecordPanelHeader />);
    await user.click(screen.getByRole('button', { name: 'Mark complete' }));

    expect(mocks.submit).toHaveBeenCalledWith({ disableSuccessStatus: true });
    expect(undoToasts()).toHaveLength(0);

    await act(() => {
      land({ res: { ok: true } });

      return Promise.resolve();
    });

    expect(undoToasts().at(-1)?.[0]).toMatch(/^.rogbot:toastCompleted\(task\)$/);

    act(() => lastUndo()());

    await waitFor(() =>
      expect(calls).toContainEqual({
        method: 'PATCH',
        url: expect.stringContaining('/api/tasks/9'),
      }),
    );
  });

  it('a Mark complete save that fails offers no Undo', async () => {
    mocks.useAsDone = 'completed';
    vi.mocked(mocks.submit).mockResolvedValueOnce({ res: { ok: false } });

    const user = userEvent.setup();

    render(<RecordPanelHeader />);
    await user.click(screen.getByRole('button', { name: 'Mark complete' }));

    await waitFor(() => expect(mocks.submit).toHaveBeenCalled());
    await act(() => Promise.resolve());

    expect(undoToasts()).toHaveLength(0);
  });
});
