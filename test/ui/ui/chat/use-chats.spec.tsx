import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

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
});
