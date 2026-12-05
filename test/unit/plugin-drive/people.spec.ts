import { describe, expect, it } from 'vitest';

import {
  type DriveRuntime,
  trimPeople,
} from '../../../packages/plugins/plugin-drive/src/runtime.js';

const runtime = { usersSlug: 'users', userTitle: 'displayName' } as DriveRuntime;

const maya = {
  id: 1,
  name: 'Maya Chen',
  email: 'maya@example.com',
  displayName: 'Maya',
  monthlyBudget: 500,
  spendCounter: 12,
  sessions: [{ id: 's1', expiresAt: '2027-01-01' }],
};

describe('trimPeople', () => {
  it("keeps only a populated owner's and grantee's id, name, email and title", () => {
    const trimmed = trimPeople(runtime, {
      id: 2,
      owner: maya,
      grants: [
        { to: 'user', user: maya, level: 'view' },
        { to: 'everyone', level: 'view' },
      ],
    });

    const person = { id: 1, name: 'Maya Chen', email: 'maya@example.com', displayName: 'Maya' };

    expect(trimmed.owner).toEqual(person);
    expect(trimmed.grants).toEqual([
      { to: 'user', user: person, level: 'view' },
      { to: 'everyone', level: 'view' },
    ]);
  });

  it('leaves ids and empty values as they are', () => {
    expect(trimPeople(runtime, { id: 2, owner: 1, grants: [{ to: 'user', user: 3 }] })).toEqual({
      id: 2,
      owner: 1,
      grants: [{ to: 'user', user: 3 }],
    });
    expect(trimPeople(runtime, { id: 2, owner: null })).toEqual({ id: 2, owner: null });
  });
});
