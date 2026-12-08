import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Answer = { body: unknown; status: number };

const mocks = vi.hoisted(() => ({
  guardBlocks: false,
  panel: {
    guard: undefined as unknown as (action: () => void, record?: number | string) => void,
    notify: undefined as unknown as (...args: unknown[]) => void,
    switchTo: undefined as unknown as (...args: unknown[]) => void,
  },
  toast: undefined as unknown as ((...args: unknown[]) => void) & {
    dismiss: (...args: unknown[]) => void;
    error: (...args: unknown[]) => void;
    success: (...args: unknown[]) => void;
  },
  trash: false,
}));

mocks.toast = Object.assign(vi.fn(), { dismiss: vi.fn(), error: vi.fn(), success: vi.fn() });
mocks.panel.switchTo = vi.fn();
mocks.panel.notify = vi.fn();

mocks.panel.guard = vi.fn((action: () => void) => {
  if (!mocks.guardBlocks) action();
});

const t = (key: string, vars?: Record<string, unknown>) =>
  vars?.object ? `${key}(${String(vars.object)})` : key;

vi.mock('@payloadcms/ui', () => ({
  Button: ({ children }: { children: unknown }) => (
    <button type="button">{children as never}</button>
  ),
  ConfirmationModal: ({ onConfirm }: { onConfirm: () => void }) => (
    <button onClick={onConfirm} type="button">
      confirm-delete
    </button>
  ),
  toast: mocks.toast,
  useAuth: () => ({ permissions: { collections: { tasks: { create: true } } } }),
  useConfig: () => ({
    config: { admin: {}, routes: { admin: '/admin', api: '/api' } },
    getEntityConfig: () => ({
      admin: { useAsTitle: 'title' },
      fields: [{ name: 'title', type: 'text' }],
      labels: { plural: 'Tasks', singular: 'Task' },
      slug: 'tasks',
      trash: mocks.trash,
    }),
  }),
  useDocumentInfo: () => ({
    collectionSlug: 'tasks',
    hasDeletePermission: true,
    hasSavePermission: true,
    id: 9,
  }),
  useDocumentTitle: () => ({ title: 'Budget' }),
  useField: () => ({ setValue: vi.fn(), value: false }),
  useForm: () => ({ submit: vi.fn() }),
  useFormFields: (selector: (state: [Record<string, { value: unknown }>]) => unknown) =>
    selector([{}]),
  useFormModified: () => false,
  useModal: () => ({ closeModal: vi.fn(), openModal: vi.fn() }),
  useTranslation: () => ({ i18n: { language: 'en', t }, t }),
}));

vi.mock('../../../../../packages/ui/src/admin/views/panel/PanelConfig.client.js', () => ({
  usePanelLayout: () => ({ titlePath: 'title' }),
}));

vi.mock('../../../../../packages/ui/src/admin/views/panel/RecordPanelProvider.client.js', () => ({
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

beforeEach(() => {
  mocks.guardBlocks = false;
  mocks.trash = false;
  calls = [];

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
  vi.unstubAllGlobals();
  vi.mocked(mocks.toast).mockClear();
  vi.mocked(mocks.toast.error).mockClear();
  vi.mocked(mocks.panel.switchTo).mockClear();
  vi.mocked(mocks.panel.guard).mockClear();
});

async function choose(item: string) {
  const user = userEvent.setup();

  render(<RecordPanelHeader />);
  await user.click(screen.getByRole('button', { name: 'general:moreOptions' }));
  await user.click(await screen.findByRole('menuitem', { name: item }));
}

function lastUndo(): () => void {
  const call = vi
    .mocked(mocks.toast)
    .mock.calls.filter(
      ([, options]) => (options as { className?: string })?.className === 'fb-undo-toast',
    )
    .at(-1);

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

  it('Undo of a duplicate asks before switching away from unsaved edits', async () => {
    await choose('general:duplicate');
    await waitFor(() => expect(mocks.panel.switchTo).toHaveBeenCalledWith(77));

    mocks.guardBlocks = true;
    act(() => lastUndo()());

    await waitFor(() =>
      expect(mocks.panel.guard).toHaveBeenLastCalledWith(expect.any(Function), 77),
    );

    expect(mocks.panel.switchTo).toHaveBeenCalledTimes(1);
  });

  it('Undo of a duplicate switches back only while the panel still shows the copy', async () => {
    await choose('general:duplicate');
    await waitFor(() => expect(mocks.panel.switchTo).toHaveBeenCalledWith(77));

    act(() => lastUndo()());
    await waitFor(() => expect(mocks.panel.switchTo).toHaveBeenCalledTimes(2));

    expect(mocks.panel.switchTo).toHaveBeenLastCalledWith(9, { from: 77 });
  });
});
