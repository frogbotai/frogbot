import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  closeModal: vi.fn(),
  toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }),
}));

vi.mock('@payloadcms/ui', () => ({
  ConfirmationModal: ({
    confirmLabel,
    onConfirm,
  }: {
    confirmLabel: string;
    onConfirm: () => Promise<void>;
  }) => (
    <button onClick={() => void onConfirm().catch(() => undefined)} type="button">
      {confirmLabel}
    </button>
  ),
  toast: mocks.toast,
  useConfig: () => ({
    config: { routes: { api: '/api' } },
    getEntityConfig: () => ({ labels: { plural: 'Tasks', singular: 'Task' } }),
  }),
  useDocumentInfo: () => ({ collectionSlug: 'tasks', id: 7 }),
  useDocumentTitle: () => ({ title: 'Budget feature' }),
  useModal: () => ({ closeModal: mocks.closeModal }),
  useTranslation: () => {
    const t = (key: string) => key.split(':')[1];

    return { i18n: { language: 'en', t }, t };
  },
}));

const { DeleteRecord, deleteModalSlug } =
  await import('../../../../../packages/ui/src/admin/views/panel/DeleteRecord.client.js');

const onDeleted = vi.fn();

function confirmDelete(respond: () => Promise<Response>) {
  const fetch = vi.fn(respond);

  vi.stubGlobal('fetch', fetch);
  render(<DeleteRecord onDeleted={onDeleted} permanent={false} />);
  fireEvent.click(screen.getByRole('button', { name: 'delete' }));

  return fetch;
}

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.unstubAllGlobals());

describe('DeleteRecord', () => {
  it('deletes the record and says so', async () => {
    const fetch = confirmDelete(() => Promise.resolve(Response.json({ doc: { id: 7 } })));

    await waitFor(() => expect(onDeleted).toHaveBeenCalled());

    expect(fetch).toHaveBeenCalledWith('/api/tasks/7', {
      credentials: 'include',
      method: 'DELETE',
    });
    expect(mocks.closeModal).toHaveBeenCalledWith(deleteModalSlug('tasks'));
    expect(mocks.toast.success).toHaveBeenCalledTimes(1);
  });

  it.each([
    [
      'the server refuses',
      () => Promise.resolve(Response.json({}, { status: 500 })),
      'DeletingTitle',
    ],
    [
      "the server can't be reached",
      () => Promise.reject(new TypeError('Failed to fetch')),
      'ToastUnreachable',
    ],
  ])('closes and says so when %s', async (_, respond, message) => {
    confirmDelete(respond);

    await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledTimes(1));

    expect(mocks.toast.error).toHaveBeenCalledWith(message, expect.anything());
    expect(mocks.closeModal).toHaveBeenCalledWith(deleteModalSlug('tasks'));
    expect(onDeleted).not.toHaveBeenCalled();
  });
});
