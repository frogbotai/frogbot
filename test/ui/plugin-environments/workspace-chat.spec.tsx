import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createBlank } from '../../../packages/plugins/plugin-environments/src/client/api.js';
import {
  WorkspaceChat,
  type WorkspaceChatProps,
  type WorkspaceSelection,
} from '../../../packages/plugins/plugin-environments/src/client/index.js';
import { createRestChatAdapter } from '../../../packages/ui/src/chat/rest/adapter.js';
import { ChatProvider, ComposerMenuItem } from '../../../packages/ui/src/exports/chat.js';
import { composerText, type } from '../ui/chat/composerEditor.js';

const agent = 'engineer';
const environment = {
  ...createBlank(),
  name: 'Engineering',
  key: 'saved:team:3',
  series: 'team',
  revision: 3,
  archived: false,
};

const repo = {
  url: 'https://git.example.org/tools/ledger.git',
  branch: 'release',
  directory: 'api',
};

const workspace: WorkspaceSelection = { environmentKey: environment.key, repositories: [repo] };
const library = () => Response.json({ environments: [environment], trustedHosts: [] });

function mount(props: Partial<WorkspaceChatProps> = {}) {
  const network = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', network);
  function chatResponse(input: Parameters<typeof fetch>[0]) {
    const { pathname } = new URL(String(input));
    if (pathname === '/api/frogbot') {
      return Response.json({
        ai: { transcribe: false, speak: false },
        chat: { enabled: true, chatsSlug: 'chats', messagesSlug: 'messages' },
        agents: [{ slug: agent }],
      });
    }

    if (pathname === '/api/agents') return Response.json({ agents: [] });
    if (pathname.startsWith('/api/chats/')) {
      return Response.json({ id: pathname.split('/').pop(), agent });
    }

    return Response.json({ docs: [] });
  }

  const fetchChat = vi.fn<typeof fetch>((input) => Promise.resolve(chatResponse(input)));
  const adapter = createRestChatAdapter({ apiBase: 'https://test.local/api', fetch: fetchChat });
  const select = vi.fn();
  const error = vi.fn();
  const view = (options: Partial<WorkspaceChatProps>) => (
    <ChatProvider adapter={adapter}>
      <WorkspaceChat agent={agent} onChatIdChange={select} onError={error} {...options} />
    </ChatProvider>
  );

  const result = render(view(props));
  const user = userEvent.setup();
  async function open() {
    await user.click(await screen.findByRole('button', { name: 'Add files and more' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Workspace…' }));
  }

  return {
    network,
    select,
    error,
    open,
    user,
    rerender: (next: Partial<WorkspaceChatProps>) => result.rerender(view(next)),
  };
}

const button = (name: string) => screen.getByRole('button', { name });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('WorkspaceChat', () => {
  it('keeps the real composer draft and app menu items when a new workspace is selected', async () => {
    const custom = vi.fn();
    const { network, select, user, error } = mount({
      chatsEndpoint: '/rest/threads/',
      environmentsEndpoint: '/rest/machines/',
      composerMenuItems: <ComposerMenuItem onSelect={custom}>Attach ticket</ComposerMenuItem>,
    });

    network
      .mockResolvedValueOnce(Response.json({ docs: [{ workspace }, { workspace }] }))
      .mockResolvedValueOnce(library())
      .mockResolvedValueOnce(Response.json({ doc: { id: 45, workspace } }));

    const composer = await screen.findByRole('textbox', { name: 'Message' });
    type('Please check the release', composer);
    await user.click(button('Add files and more'));

    expect(await screen.findByRole('menuitem', { name: 'Attach ticket' })).toBeTruthy();

    await user.click(screen.getByRole('menuitem', { name: 'Workspace…' }));
    await user.click(await screen.findByRole('button', { name: 'Recent' }));

    expect(screen.getAllByRole('menuitem')).toHaveLength(1);

    await user.click(screen.getByRole('menuitem', { name: /ledger/ }));
    await user.click(button('Use workspace'));

    await waitFor(() => expect(select).toHaveBeenCalledWith(45));

    expect(select).toHaveBeenCalledOnce();
    expect(await screen.findByRole('textbox', { name: 'Message' })).toBe(composer);
    expect(composerText()).toBe('Please check the release');
    expect(custom).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
    expect(network.mock.calls.map(([path]) => path)).toEqual([
      '/rest/threads?sort=-updatedAt&limit=12&depth=0',
      '/rest/machines',
      '/rest/threads',
    ]);
    expect(JSON.parse(String(network.mock.calls[2][1]?.body))).toEqual({ agent, workspace });
  });

  it('ignores a late load after the controlled chat changes and shows only the new selection', async () => {
    const { network, open, rerender, select } = mount({ chatId: 'old' });
    const previous = Promise.withResolvers<Response>();
    network.mockReturnValueOnce(previous.promise);
    await open();

    rerender({ chatId: 'next' });

    expect(network.mock.calls[0][1]?.signal?.aborted).toBe(true);

    network.mockResolvedValueOnce(Response.json({ id: 'next', workspace: null }));
    await open();
    await screen.findByText('Default workspace');

    await act(async () => {
      previous.resolve(Response.json({ id: 'old', workspace }));
      await previous.promise;
    });

    expect(screen.getByText('Default workspace')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Use workspace' })).toBeNull();
    expect(network.mock.calls[1][0]).toBe('/api/chats/next?depth=0');
    expect(select).not.toHaveBeenCalled();
  });

  it('surfaces load and save failures, supports retry, and leaves both drafts intact', async () => {
    const { network, open, error, select } = mount();

    network
      .mockRejectedValueOnce(new TypeError('offline'))
      .mockResolvedValueOnce(Response.json({ docs: [] }))
      .mockResolvedValueOnce(library())
      .mockResolvedValueOnce(
        Response.json({ detail: 'This version was archived.' }, { status: 409 }),
      );

    type('Build docs', await screen.findByRole('textbox', { name: 'Message' }));
    await open();

    expect((await screen.findByRole('alert')).textContent).toContain('Could not load');

    fireEvent.click(button('Retry'));
    fireEvent.click(await screen.findByRole('button', { name: 'Add repository' }));

    fireEvent.change(screen.getByRole('textbox', { name: 'Repository URL' }), {
      target: { value: repo.url },
    });

    fireEvent.click(button('Use workspace'));

    expect((await screen.findByRole('alert')).textContent).toContain('archived');
    expect(screen.getByDisplayValue(repo.url)).toBeTruthy();
    expect(error).toHaveBeenCalledTimes(2);
    expect(select).not.toHaveBeenCalled();

    fireEvent.click(button('Cancel'));

    expect(composerText()).toBe('Build docs');
  });

  it('does not navigate back to a stale workspace when an earlier create finishes late', async () => {
    const { network, open, rerender, select, error } = mount();
    const pending = Promise.withResolvers<Response>();

    network
      .mockResolvedValueOnce(Response.json({ docs: [] }))
      .mockResolvedValueOnce(library())
      .mockReturnValueOnce(pending.promise);

    await open();
    await screen.findByRole('button', { name: /^Engineering/ });
    fireEvent.click(button('Use workspace'));
    await screen.findByRole('button', { name: 'Saving…' });

    rerender({ chatId: 42 });

    expect(network.mock.calls[2][1]?.signal?.aborted).toBe(true);

    network.mockResolvedValueOnce(Response.json({ id: 42, workspace: null }));
    await open();
    await screen.findByText('Default workspace');

    await act(async () => {
      pending.resolve(Response.json({ doc: { id: 10, workspace } }));
      await pending.promise;
    });

    expect(screen.getByText('Default workspace')).toBeTruthy();
    expect(select).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });

  it('handles a non-JSON server error and refuses a success response without a saved workspace', async () => {
    const { network, open, error, select } = mount();

    network
      .mockResolvedValueOnce(new Response('<html>Gateway unavailable</html>', { status: 502 }))
      .mockResolvedValueOnce(Response.json({ docs: [] }))
      .mockResolvedValueOnce(library())
      .mockResolvedValueOnce(Response.json({ doc: { id: 'incomplete' } }));

    await open();

    expect((await screen.findByRole('alert')).textContent).toContain('HTTP 502');

    fireEvent.click(button('Retry'));
    await screen.findByRole('button', { name: /^Engineering/ });
    fireEvent.click(button('Use workspace'));

    expect((await screen.findByRole('alert')).textContent).toContain('did not save');
    expect(select).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledTimes(2);
  });
});
