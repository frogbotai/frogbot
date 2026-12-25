import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';

import { ChatHistoryActions } from '../../../../packages/ui/src/chat/chat-history-actions';
import { createRestChatAdapter } from '../../../../packages/ui/src/chat/rest/adapter';

function actions(title: string) {
  return (
    <ChatHistoryActions adapter={adapter} chat={{ id: 'chat-1', title }}>
      <div>Conversation</div>
    </ChatHistoryActions>
  );
}

const adapter = createRestChatAdapter({
  chatsSlug: 'chats',
  fetch: vi.fn<typeof globalThis.fetch>(() => Promise.reject(new Error('offline'))),
});

async function openRename() {
  const user = userEvent.setup();

  await user.click(screen.getByRole('button', { name: 'Chat actions' }));
  await user.click(await screen.findByRole('menuitem', { name: 'Rename' }));

  return {
    input: await screen.findByRole<HTMLInputElement>('textbox', { name: 'Chat title' }),
    user,
  };
}

it('never moves the caret out of the title as the menu that opened it closes', async () => {
  const focused: (null | string)[] = [];

  render(actions('Generated title'));

  document.addEventListener('focusin', ({ target }) =>
    focused.push((target as Element).getAttribute('aria-label')),
  );

  const { user } = await openRename();

  await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  await user.keyboard('Bridge plan');

  expect(focused.slice(focused.indexOf('Chat title'))).toEqual(['Chat title']);
});

it('gives focus back to the row when its menu closes without a pick', async () => {
  const user = userEvent.setup();

  render(actions('Generated title'));

  const trigger = screen.getByRole('button', { name: 'Chat actions' });

  await user.click(trigger);
  await user.keyboard('{Escape}');

  await waitFor(() => expect(document.activeElement).toBe(trigger));
});

it('keeps a typed title when the chat gets a new title meanwhile', async () => {
  const { rerender } = render(actions('Untitled'));
  const { input, user } = await openRename();

  await user.clear(input);
  await user.type(input, 'Bridge plan');
  rerender(actions('Generated title'));

  expect(input.value).toBe('Bridge plan');
});

it('follows a new title until something is typed', async () => {
  const { rerender } = render(actions('Untitled'));
  const { input } = await openRename();

  rerender(actions('Generated title'));

  expect(input.value).toBe('Generated title');
});
