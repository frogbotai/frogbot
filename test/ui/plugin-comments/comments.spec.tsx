import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const toast = vi.hoisted(() => ({ error: vi.fn() }));

vi.mock('@frogbotai/ui/admin', () => ({
  toast,
  useConfig: () => ({ config: { routes: { api: '/api' } } }),
}));

vi.mock('../../../packages/plugins/plugin-comments/src/client/CommentEditor.js', () => ({
  CommentEditor: ({ onSubmit }: { onSubmit: (body: unknown) => Promise<boolean> }) => (
    <button onClick={() => void onSubmit({})}>Comment</button>
  ),
}));

vi.mock('../../../packages/plugins/plugin-comments/src/client/CommentList.js', () => ({
  CommentList: ({
    onDelete,
    onEdit,
  }: {
    onDelete: (id: number) => void;
    onEdit: (id: number, body: unknown) => Promise<boolean>;
  }) => (
    <>
      <button onClick={() => onDelete(1)}>Delete</button>
      <button onClick={() => void onEdit(1, {})}>Save</button>
    </>
  ),
}));

const { Comments } =
  await import('../../../packages/plugins/plugin-comments/src/client/Comments.js');

const target = { collection: 'tasks', commentsSlug: 'comments', documentId: 4 };
const fetchMock = vi.fn();

beforeEach(() => {
  toast.error.mockClear();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  render(<Comments initial={[]} schemaPath="collection.comments.body" target={target} />);
});

describe('Comments', () => {
  it.each(['Comment', 'Save'])("shows the server's message when %s is refused", async (button) => {
    fetchMock.mockResolvedValue(
      Response.json({ errors: [{ message: 'A comment needs some text.' }] }, { status: 400 }),
    );

    fireEvent.click(screen.getByRole('button', { name: button }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('A comment needs some text.'));

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['Comment', 'The comment could not be saved.'],
    ['Save', 'The comment could not be saved.'],
    ['Delete', 'The comment could not be deleted.'],
  ])('says so when %s never reaches the server', async (button, message) => {
    fetchMock.mockImplementation(() => Promise.reject(new TypeError('Failed to fetch')));

    fireEvent.click(screen.getByRole('button', { name: button }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(message));
  });
});
