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
  it("keeps only a populated owner's, viewer's and editor's id, name, email and title", () => {
    const trimmed = trimPeople(runtime, {
      id: 2,
      owner: maya,
      viewers: [maya],
      editors: [maya, 3],
      everyone: 'view',
    });

    const person = { id: 1, name: 'Maya Chen', email: 'maya@example.com', displayName: 'Maya' };

    expect(trimmed.owner).toEqual(person);
    expect(trimmed.viewers).toEqual([person]);
    expect(trimmed.editors).toEqual([person, 3]);
    expect(trimmed.everyone).toBe('view');
  });

  it('leaves ids and empty values as they are', () => {
    expect(trimPeople(runtime, { id: 2, owner: 1, viewers: [3], editors: [] })).toEqual({
      id: 2,
      owner: 1,
      viewers: [3],
      editors: [],
    });
    expect(trimPeople(runtime, { id: 2, owner: null })).toEqual({ id: 2, owner: null });
  });
});
