import { describe, expect, it } from 'vitest';

import { canRunLater } from '../../../../packages/frogbot/src/chat/turn/actor.js';
import type { FrogBotRequest } from '../../../../packages/frogbot/src/types/request.js';

const from = (user: Record<string, unknown> | null) =>
  canRunLater({ user } as unknown as FrogBotRequest);

describe('canRunLater', () => {
  it.each([
    ['nobody signed in', null],
    ['a user set by server code', { collection: 'users', id: 1 }],
    ['a password session', { _strategy: 'local-jwt', collection: 'users', id: 1 }],
    ['an `auth.signIn` session', { _strategy: 'users-sign-in', collection: 'users', id: 1 }],
  ])('lets a message wait for %s', (_name, user) => {
    expect(from(user)).toBe(true);
  });

  it.each([
    ['an API key', { _strategy: 'api-key', collection: 'users', id: 1 }],
    ['any other custom strategy', { _strategy: 'partner-token', collection: 'users', id: 1 }],
    ["another collection's sign-in", { _strategy: 'staff-sign-in', collection: 'users', id: 1 }],
  ])('refuses %s', (_name, user) => {
    expect(from(user)).toBe(false);
  });
});
