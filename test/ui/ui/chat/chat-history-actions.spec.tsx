import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';

import { ChatHistoryActions } from '../../../../packages/ui/src/chat/chat-history-actions';
import { createRestChatAdapter } from '../../../../packages/ui/src/chat/rest/adapter';

function actions(title: string) {
  return (
    <ChatHistoryActions adapter={adapter} chat={{ id: 'chat-1', title, agent: 'general' }}>
      <div>Conversation</div>
    </ChatHistoryActions>
  );
}

const request = vi.fn<typeof globalThis.fetch>(() =>
  Promise.resolve(new Response(JSON.stringify({ suggestion: 'Night frogs' }))),
);

const adapter = createRestChatAdapter({ chatsSlug: 'chats', fetch: request });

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

it('leaves a title that arrived meanwhile alone when nothing was typed', async () => {
  const { rerender } = render(actions('Untitled'));
  const { user } = await openRename();

  request.mockClear();
  rerender(actions('Generated title'));
  await user.click(screen.getByRole('button', { name: 'Save' }));

  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

  expect(request).not.toHaveBeenCalled();
});

it('saves what the field shows, also when no change event reached React', async () => {
  render(actions('Generated title'));

  const { input, user } = await openRename();

  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'Plan B');
  await user.click(screen.getByRole('button', { name: 'Save' }));

  await waitFor(() =>
    expect(request).toHaveBeenLastCalledWith(
      '/api/chats/chat-1',
      expect.objectContaining({ body: JSON.stringify({ title: 'Plan B' }), method: 'PATCH' }),
    ),
  );
});
