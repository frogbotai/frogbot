import { describe, expect, it } from 'vitest';

import { defaultChatTurnsCollection } from '../../../../../packages/frogbot/src/chat/collections/turns.js';
import type { FrogBotRequest } from '../../../../../packages/frogbot/src/types/request.js';

const collection = defaultChatTurnsCollection();

describe('defaultChatTurnsCollection', () => {
  it.each(['create', 'read', 'update', 'delete'] as const)(
    'denies %s through the API, even for authenticated users',
    async (operation) => {
      const req = { user: { id: 'u1' } } as FrogBotRequest;

      expect(await collection.access?.[operation]?.({ req } as never)).toBe(false);
    },
  );
});
