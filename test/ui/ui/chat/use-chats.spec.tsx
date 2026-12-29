import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ChatDocument, ChatPage } from '../../../../packages/ui/src/chat/adapter';
import { createRestChatAdapter } from '../../../../packages/ui/src/chat/rest/adapter';
import { emitChatMutation, useChats } from '../../../../packages/ui/src/chat/use-chats';

const chat: ChatDocument = { id: 'chat-1', agent: 'general', title: 'Quarterly refund summary' };

const page = (doc: ChatDocument): ChatPage => ({
  docs: [doc],
  page: 1,
  totalDocs: 1,
  totalPages: 1,
  hasNextPage: false,
  hasPrevPage: false,
});

describe('useChats', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('keeps a refresh under way when its component renders again with the same first page', async () => {
    let respond = (_response: Response) => {};

    const response = new Promise<Response>((resolve) => {
      respond = resolve;
    });

    const adapter = createRestChatAdapter({
      fetch: vi.fn<typeof globalThis.fetch>(() => response),
      chatsSlug: 'chats',
    });

    const { rerender, result } = renderHook(() =>
      useChats({ adapter, initialData: page(chat), revalidate: true }),
    );

    act(() => emitChatMutation());
    rerender();
    respond(Response.json(page({ ...chat, title: 'Enterprise refunds' })));

    await waitFor(() => expect(result.current.docs?.[0].title).toBe('Enterprise refunds'));
  });

  it('stops polling while the tab is hidden and refreshes once when it is shown', async () => {
    vi.useFakeTimers();
    let visibility: DocumentVisibilityState = 'visible';
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);

    const show = (state: DocumentVisibilityState) => {
      visibility = state;
      document.dispatchEvent(new Event('visibilitychange'));
    };

    const fetch = vi.fn<typeof globalThis.fetch>(() => Promise.resolve(Response.json(page(chat))));
    const adapter = createRestChatAdapter({ fetch, chatsSlug: 'chats' });
    const { unmount } = renderHook(() =>
      useChats({ adapter, initialData: page(chat), revalidate: true, refreshInterval: 1000 }),
    );

    await act(() => vi.advanceTimersByTimeAsync(2000));

    expect(fetch).toHaveBeenCalledTimes(2);

    act(() => show('hidden'));
    act(() => show('visible'));

    expect(fetch).toHaveBeenCalledTimes(2);

    act(() => show('hidden'));
    await act(() => vi.advanceTimersByTimeAsync(20_000));

    expect(fetch).toHaveBeenCalledTimes(2);

    await act(() => {
      show('visible');

      return vi.advanceTimersByTimeAsync(0);
    });

    expect(fetch).toHaveBeenCalledTimes(3);

    await act(() => vi.advanceTimersByTimeAsync(1000));

    expect(fetch).toHaveBeenCalledTimes(4);

    unmount();
  });
});
