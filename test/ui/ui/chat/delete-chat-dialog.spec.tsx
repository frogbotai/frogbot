import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import type { ChatPlatformAdapter, ChatVMWork } from '../../../../packages/ui/src/chat/adapter';
import { DeleteChatDialog } from '../../../../packages/ui/src/chat/delete-chat-dialog';

const chat = { id: 7, agent: 'coder', title: 'Fix the build' };

const entry = (work: ChatVMWork['work'], environment: string | null = 'node-web'): ChatVMWork => ({
  chat: { id: 7, title: 'Fix the build' },
  vm: { id: `vm-${environment}`, environment },
  work,
});

function open(overrides: Partial<ChatPlatformAdapter>) {
  const onDeleted = vi.fn();
  const onOpenChange = vi.fn();

  render(
    <DeleteChatDialog
      adapter={overrides as ChatPlatformAdapter}
      chat={chat}
      onDeleted={onDeleted}
      onOpenChange={onOpenChange}
      open
    />,
  );

  return { onDeleted, onOpenChange, user: userEvent.setup() };
}

const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
const done = () => Promise.resolve();

describe('DeleteChatDialog', () => {
  it('moves the chat to the trash by default, and says its VM keeps its files', async () => {
    const trashChat = vi.fn(done);
    const deleteChat = vi.fn(done);
    const { onDeleted, onOpenChange, user } = open({
      trashChat,
      deleteChat,
      unsavedWork: () => Promise.resolve([entry({ files: 2, commits: 1 })]),
    });

    await screen.findByText('You can restore it later. Its VM stops and keeps its files.');

    expect(screen.queryByText(/uncommitted/)).toBeNull();

    await user.click(button('Move to trash'));

    expect(trashChat).toHaveBeenCalledExactlyOnceWith(7);
    expect(deleteChat).not.toHaveBeenCalled();
    expect(onDeleted).toHaveBeenCalledExactlyOnceWith(chat);
    expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
  });

  it.each([
    [
      [entry({ files: 2, commits: 1 })],
      [
        'Its VM “node-web” has 2 uncommitted files and 1 unpushed commit. They will be deleted too.',
      ],
    ],
    [
      [entry({ files: 0, commits: 1 }, null)],
      ['Its VM has 1 unpushed commit. It will be deleted too.'],
    ],
    [
      [entry(null)],
      [
        "We couldn't check its VM “node-web” for uncommitted files or unpushed commits. Any it has will be deleted too. To check first, restore the chat if it's in the trash, then ask its agent what isn't pushed.",
      ],
    ],
    [
      [entry({ files: 0, commits: 0 }), entry({ files: 1, commits: 0 }, 'python')],
      [
        'Its VM “node-web” will be deleted too. It has no uncommitted files or unpushed commits.',
        'Its VM “python” has 1 uncommitted file. It will be deleted too.',
      ],
    ],
    [[], []],
  ])('warns about what a permanent delete loses: %#', async (vms, warnings) => {
    const deleteChat = vi.fn(done);
    const { user } = open({
      trashChat: done,
      deleteChat,
      unsavedWork: () => Promise.resolve(vms),
    });

    await user.click(screen.getByRole('checkbox', { name: 'Delete permanently' }));

    const shown = screen.queryAllByText(/its VM/i).map((node) => node.textContent);

    expect(shown).toEqual(warnings);

    await user.click(button('Delete permanently'));

    expect(deleteChat).toHaveBeenCalledExactlyOnceWith(7);
  });

  it('refreshes the counts when choosing permanent deletion and names the affected threads', async () => {
    const deleteChat = vi.fn(done);
    const clean = entry({ files: 0, commits: 0 }, 'workspace:7');
    const worker = {
      ...entry({ files: 2, commits: 0 }, 'workspace:8'),
      chat: { id: 8, title: 'Update delivery UI' },
    };

    const other = {
      ...entry({ files: 0, commits: 1 }, 'workspace:9'),
      chat: { id: 9, title: 'Fix rate rounding' },
    };

    const unsavedWork = vi
      .fn()
      .mockResolvedValueOnce([clean, worker, other])
      .mockResolvedValueOnce([clean, { ...worker, work: { files: 3, commits: 0 } }, other]);

    const { user } = open({ trashChat: done, deleteChat, unsavedWork });

    await screen.findByText(/restore the chat and its threads/);
    await user.click(screen.getByRole('checkbox', { name: 'Delete permanently' }));
    await screen.findByText('3 uncommitted files');

    expect(screen.getByText('Update delivery UI').parentElement?.textContent).toContain(
      '3 uncommitted files',
    );
    expect(screen.getByText('Fix rate rounding').parentElement?.textContent).toContain(
      '1 unpushed commit',
    );
    expect(screen.getByRole('alert').textContent).not.toMatch(/workspace:|Fix the build/);

    await user.click(button('Cancel'));

    expect(deleteChat).not.toHaveBeenCalled();
  });

  it('waits for the check before it can delete for good, and warns when the check fails', async () => {
    let fail = () => {};

    const { user } = open({
      trashChat: done,
      deleteChat: done,
      unsavedWork: () =>
        new Promise((_resolve, reject) => {
          fail = () => reject(new Error('offline'));
        }),
    });

    expect(button('Move to trash').disabled).toBe(false);

    await user.click(screen.getByRole('checkbox', { name: 'Delete permanently' }));

    expect(screen.getByRole('status').textContent).toBe('Checking for unsaved work…');
    expect(button('Delete permanently').disabled).toBe(true);

    fail();

    await screen.findByText(/We couldn’t check for uncommitted files or unpushed commits/);

    expect(button('Delete permanently').disabled).toBe(false);
  });

  it('stays open with the reason when it fails, and can be tried again', async () => {
    const detail = "The VM server can't be reached, so nothing changed.";
    const deleteChat = vi
      .fn(done)
      .mockRejectedValueOnce(new Error(detail))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockRejectedValueOnce(new Error());

    const { onDeleted, onOpenChange, user } = open({ deleteChat });

    for (const reason of [detail, /Check your connection/, /Check your connection/]) {
      await user.click(button('Delete permanently'));
      await screen.findByText(reason);

      expect(screen.getAllByRole('alert')).toHaveLength(1);
    }

    expect(onOpenChange).not.toHaveBeenCalled();
    expect(onDeleted).not.toHaveBeenCalled();

    await user.click(button('Delete permanently'));

    expect(onDeleted).toHaveBeenCalledOnce();
    expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
  });

  it('offers only what the adapter can do', () => {
    open({ trashChat: done });

    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(button('Move to trash')).toBeTruthy();
  });
});
