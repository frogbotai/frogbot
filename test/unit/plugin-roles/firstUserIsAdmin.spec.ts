import { describe, expect, it, vi } from 'vitest';

import { firstUserIsAdmin } from '../../../packages/plugins/plugin-roles/src/index.js';

type HookArgs = Parameters<typeof firstUserIsAdmin>[0];

function save(operation: HookArgs['operation'], users: object[]) {
  const find = vi.fn(() => Promise.resolve({ docs: users }));
  const args = {
    collection: { slug: 'users' },
    data: { email: 'ada@example.com', roles: ['member'] },
    operation,
    req: { frogbot: { find } },
  } as unknown as HookArgs;

  return { find, saved: firstUserIsAdmin(args) };
}

describe('firstUserIsAdmin', () => {
  it('makes the first user an admin', async () => {
    const { find, saved } = save('create', []);

    expect(await saved).toEqual({ email: 'ada@example.com', roles: ['admin'] });
    expect(find).toHaveBeenCalledWith(
      expect.objectContaining({ collection: 'users', overrideAccess: true }),
    );
  });

  it('leaves the roles of everyone after them alone', async () => {
    expect(await save('create', [{ id: 1 }]).saved).toEqual({
      email: 'ada@example.com',
      roles: ['member'],
    });
  });

  it('leaves updates alone without looking for users', async () => {
    const { find, saved } = save('update', []);

    expect(await saved).toEqual({ email: 'ada@example.com', roles: ['member'] });
    expect(find).not.toHaveBeenCalled();
  });
});
