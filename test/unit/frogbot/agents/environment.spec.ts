import { describe, expect, it } from 'vitest';

import type { AgentConfig } from '../../../../packages/frogbot/src/agents/types.js';
import { sanitize } from '../../../../packages/frogbot/src/config/sanitize.js';
import type { FrogBotConfig } from '../../../../packages/frogbot/src/config/types.js';

const config = (environment: unknown): FrogBotConfig => ({
  secret: 'test-secret',
  db: {} as FrogBotConfig['db'],
  collections: [{ slug: 'users', auth: true, fields: [] }],
  ai: { providers: { openai: true }, defaultModel: 'openai/gpt-5.5' } as never,
  agents: [{ slug: 'coder', instructions: 'Help', environment } as AgentConfig],
});

describe('agent environment', () => {
  it('passes a name or a function through unread', () => {
    const pick = () => ({ name: 'project', image: 'node:22' });

    expect(sanitize(config('node-web')).agents?.[0]?.environment).toBe('node-web');
    expect(sanitize(config(pick)).agents?.[0]?.environment).toBe(pick);
  });

  it.each([[''], [3], [{ name: 'node-web' }]])('refuses %j at startup', (environment) => {
    expect(() => sanitize(config(environment))).toThrow(
      "Agent 'coder' environment must be a name or a function.",
    );
  });
});
