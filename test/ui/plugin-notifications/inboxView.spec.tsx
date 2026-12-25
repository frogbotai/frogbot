import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@frogbotai/ui/admin/rsc', () => ({
  DefaultTemplate: () => null,
  getPreferences: () => Promise.resolve(undefined),
  upsertPreferences: () => Promise.resolve(),
}));

vi.mock('frogbot/internal', () => ({ attachRegisteredFrogBot: (req: unknown) => req }));

vi.mock('../../../packages/plugins/plugin-notifications/src/client/Inbox.js', () => ({
  Inbox: () => null,
}));

const { InboxView } =
  await import('../../../packages/plugins/plugin-notifications/src/rsc/InboxView.js');

const locked = () => Promise.reject(new Error('database is locked'));

const inbox = ({
  count = () => Promise.resolve({ totalDocs: 0 }),
  find = () => Promise.resolve({ docs: [], hasNextPage: false }),
}: {
  count?: () => Promise<unknown>;
  find?: () => Promise<unknown>;
}) =>
  InboxView({
    initPageResult: { req: { user: { collection: 'users', id: 1 } } },
    payload: {
      config: {
        admin: {},
        custom: { 'plugin-notifications': { slug: 'notifications', userSlug: 'users' } },
      },
      count,
      find,
    },
  } as unknown as ComponentProps<typeof InboxView>);

describe('InboxView', () => {
  it("does not say you're all caught up when the notifications can't be read", async () => {
    await expect(inbox({})).resolves.toBeDefined();
    await expect(inbox({ find: locked })).rejects.toThrow('database is locked');
    await expect(inbox({ count: locked })).rejects.toThrow('database is locked');
  });
});
