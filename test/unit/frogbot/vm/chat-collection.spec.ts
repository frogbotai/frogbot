import { describe, expect, it } from 'vitest';

import { sanitize } from '../../../../packages/frogbot/src/config/sanitize.js';
import type { FrogBotConfig } from '../../../../packages/frogbot/src/config/types.js';
import { fakeVMAdapter } from '../../../../packages/frogbot/src/exports/vm-testing.js';

async function warnsBeforeDelete(vm?: ReturnType<typeof fakeVMAdapter>) {
  const config: FrogBotConfig = {
    secret: 'test-secret',
    db: {} as FrogBotConfig['db'],
    collections: [{ slug: 'users', auth: true, fields: [] }],
    ai: { providers: { openai: true }, defaultModel: 'openai/gpt-5.5' } as never,
    agents: [{ slug: 'coder', instructions: 'Help' }],
    ...(vm ? { vm } : {}),
  };

  const { collections } = await sanitize(config)._internal.payloadConfig;

  return Object.fromEntries(
    collections.map(({ slug, admin }) => [slug, admin.custom?.frogbot?.vms === true]),
  );
}

describe('the chat collection', () => {
  it('has VMs for the admin to warn about only when the app has a vm', async () => {
    const withVM = await warnsBeforeDelete(fakeVMAdapter());

    expect(withVM.chats).toBe(true);
    expect(Object.values(withVM).filter(Boolean)).toHaveLength(1);
    expect((await warnsBeforeDelete()).chats).toBe(false);
  });
});
