import { describe, expect, it } from 'vitest';

import type { AgentConfig } from '../../../../packages/frogbot/src/agents/types.js';
import { sanitize } from '../../../../packages/frogbot/src/config/sanitize.js';
import type { FrogBotConfig } from '../../../../packages/frogbot/src/config/types.js';
import { fakeVMAdapter } from '../../../../packages/frogbot/src/vm/fake/index.js';
import type { VMAdapter } from '../../../../packages/frogbot/src/vm/types.js';

const vm = Object.assign(fakeVMAdapter(), { machineFor: () => ({}) });

const config = (environment: unknown, adapter: VMAdapter | undefined = vm): FrogBotConfig => ({
  secret: 'test-secret',
  db: {} as FrogBotConfig['db'],
  collections: [{ slug: 'users', auth: true, fields: [] }],
  ai: { providers: { openai: true }, defaultModel: 'openai/gpt-5.5' } as never,
  ...(adapter ? { vm: adapter } : {}),
  agents: [{ slug: 'coder', instructions: 'Help', environment } as AgentConfig],
});

describe('agent environment', () => {
  it('passes a name or a function through unread', () => {
    const pick = () => 'node-web';

    expect(sanitize(config('node-web')).agents?.[0]?.environment).toBe('node-web');
    expect(sanitize(config(pick)).agents?.[0]?.environment).toBe(pick);
  });

  it('refuses an environment at startup when nothing defines environments', () => {
    expect(() => sanitize(config('node-web', fakeVMAdapter()))).toThrow(
      "Agent 'coder' sets `environment`, but nothing in the app defines environments: the VM adapter has no `machineFor`.",
    );
    expect(() => sanitize({ ...config('node-web'), vm: undefined })).toThrow(
      'the app has no `vm` adapter',
    );
  });

  it.each([[''], [3], [{ name: 'node-web' }]])('refuses %j at startup', (environment) => {
    expect(() => sanitize(config(environment))).toThrow(
      "Agent 'coder' environment must be a name or a function.",
    );
  });
});
