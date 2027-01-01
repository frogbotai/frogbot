import { describe, expect, it, vi } from 'vitest';

import { createRestChatAdapter } from '../../../../packages/ui/src/chat/rest/adapter';

const slugs = { chatsSlug: 'conversations', messagesSlug: 'turns', assetsSlug: 'files' };

describe('chat mutations', () => {
  it('renames through the dynamic chat collection', async () => {
    const fetch = vi.fn(() => Promise.resolve(Response.json({ id: 't1', title: 'New' })));

    await createRestChatAdapter({ fetch, ...slugs }).renameChat?.('c1', 'New');

    expect(fetch).toHaveBeenCalledWith(
      '/api/conversations/c1',
      expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ title: 'New' }) }),
    );
  });

  it('trashes a chat by setting deletedAt', async () => {
    const fetch = vi.fn((_url: string, _init?: RequestInit) => Promise.resolve(Response.json({})));

    await createRestChatAdapter({
      fetch: fetch as unknown as typeof globalThis.fetch,
      ...slugs,
    }).trashChat?.('c1');

    const [url, init] = fetch.mock.calls[0] ?? [];

    expect([url, init?.method]).toEqual(['/api/conversations/c1', 'PATCH']);
    expect(JSON.parse(String(init?.body))).toEqual({ deletedAt: expect.any(String) });
  });

  it('restores a trashed chat by clearing deletedAt', async () => {
    const fetch = vi.fn((_url: string, _init?: RequestInit) => Promise.resolve(Response.json({})));

    await createRestChatAdapter({
      fetch: fetch as unknown as typeof globalThis.fetch,
      ...slugs,
    }).restoreChat?.('c1');

    const [url, init] = fetch.mock.calls[0] ?? [];

    expect([url, init?.method]).toEqual(['/api/conversations/c1?trash=true', 'PATCH']);
    expect(JSON.parse(String(init?.body))).toEqual({ deletedAt: null });
  });

  it('deletes a chat with one DELETE, leaving its messages to the server', async () => {
    const fetch = vi.fn(() => Promise.resolve(Response.json({})));

    await createRestChatAdapter({ fetch, ...slugs }).deleteChat?.('c1');

    expect(fetch).toHaveBeenCalledExactlyOnceWith(
      '/api/conversations/c1',
      expect.objectContaining({ method: 'DELETE' }),
    );
  });
});
