import { describe, expect, it } from 'vitest';

import { buildChatEndpoints } from '../../../../packages/frogbot/src/chat/endpoints.js';
import type { FrogBotRequest } from '../../../../packages/frogbot/src/types/request.js';
import { routed } from '../../../__helpers/shared/routed.js';

describe('chat endpoints', () => {
  it('rejects anonymous title suggestions', async () => {
    const endpoint = buildChatEndpoints().find(
      (item) => item.path === '/frogbot/chat/suggest-title',
    );

    const response = await routed(() => endpoint!.handler({} as FrogBotRequest));

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toMatchObject({ code: 'auth.unauthenticated' });
  });

  it.each(['branch', 'compact', 'suggest-title'])(
    'tells broken JSON apart from a missing chat id on %s',
    async (action) => {
      const endpoint = buildChatEndpoints().find((item) => item.path === `/frogbot/chat/${action}`);

      const post = (json: () => Promise<unknown>) =>
        endpoint!.handler({ user: { id: 1 }, json } as unknown as FrogBotRequest);

      await expect(post(() => Promise.reject(new SyntaxError('bad')))).rejects.toMatchObject({
        code: 'request.invalid-json',
      });
      await expect(post(() => Promise.resolve({}))).rejects.toMatchObject({
        code: 'request.invalid',
        fields: expect.arrayContaining([{ path: 'chatId', message: 'is required' }]),
      });
    },
  );
});
