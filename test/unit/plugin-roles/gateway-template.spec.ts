import { rolesPlugin } from '@frogbotai/plugin-roles';
import type { FrogBotConfig, FrogBotRequest } from 'frogbot';
import { describe, expect, it } from 'vitest';

import {
  aiLimitAccess,
  canRevokeAnyKey,
  usageAccess,
  userAccess,
} from '../../../templates/gateway/src/roles.js';

async function requestFactory(resolveRoles: (req: FrogBotRequest) => Promise<string[]>) {
  const sanitized = await rolesPlugin({ roles: ['admin', 'user'], resolveRoles })({
    secret: 'test',
    db: {} as never,
    collections: [{ slug: 'users', auth: true, fields: [] }],
  } satisfies FrogBotConfig);

  return (id: string) =>
    ({
      user: { id, collection: 'users' },
      frogbot: { config: sanitized },
    }) as unknown as FrogBotRequest;
}

describe('gateway template roles with an async resolver', () => {
  it('keeps admin checks working when the app reads roles from a lookup', async () => {
    const request = await requestFactory((req) =>
      Promise.resolve((req.user as { id: string }).id === 'a' ? ['admin'] : ['user']),
    );

    const args = (id: string) => ({ req: request(id) }) as never;

    expect(await userAccess!.create!(args('a'))).toBe(true);
    expect(await userAccess!.create!(args('u'))).toBe(false);
    expect(await aiLimitAccess.update(args('a'))).toBe(true);
    expect(await aiLimitAccess.update(args('u'))).toBe(false);
    expect(await canRevokeAnyKey(request('a'))).toBe(true);
    expect(await canRevokeAnyKey(request('u'))).toBe(false);
    expect(await usageAccess(args('a'))).toBe(true);
    expect(await usageAccess(args('u'))).toEqual({ user: { equals: 'u' } });
  });

  it('refuses to revoke when the lookup fails, instead of throwing', async () => {
    const request = await requestFactory(() => Promise.reject(new Error('directory down')));

    expect(await canRevokeAnyKey(request('a'))).toBe(false);
  });
});
