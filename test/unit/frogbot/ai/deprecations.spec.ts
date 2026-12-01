import { describe, expect, it } from 'vitest';

import type { SanitizedAgentConfig } from '../../../../packages/frogbot/src/agents/types.js';
import { findDeprecatedModels } from '../../../../packages/frogbot/src/ai/deprecations.js';
import type { SanitizedAIConfig } from '../../../../packages/frogbot/src/ai/types.js';

const ai = (overrides: Partial<SanitizedAIConfig>) =>
  ({ providers: { openai: true }, routers: {}, ...overrides }) as SanitizedAIConfig;

const agent = (slug: string, model: SanitizedAgentConfig['model']) =>
  ({ slug, model }) as SanitizedAgentConfig;

describe('findDeprecatedModels', () => {
  it('names each AI setting, alias and agent model that uses a deprecated model', () => {
    expect(
      findDeprecatedModels({
        ai: ai({
          defaultModel: 'openai/gpt-4o',
          smallModel: 'openai/gpt-5-nano',
          routers: { fast: { model: 'openai/gpt-4o-mini' }, careful: { model: 'openai/gpt-5.5' } },
        }),
        agents: [
          agent('support', {
            default: 'openai/o3',
            options: ['openai/o3', 'openai/gpt-5.5', 'openai/gpt-4.1'],
          }),
        ],
      }),
    ).toEqual([
      { path: 'ai.defaultModel', model: 'openai/gpt-4o', replacement: 'openai/gpt-5.5' },
      { path: 'ai.smallModel', model: 'openai/gpt-5-nano', replacement: 'openai/gpt-5.6-luna' },
      {
        path: 'ai.routers.fast.model',
        model: 'openai/gpt-4o-mini',
        replacement: 'openai/gpt-5.4-mini',
      },
      { path: 'agents.support.model.default', model: 'openai/o3', replacement: 'openai/gpt-5.5' },
      {
        path: 'agents.support.model.options[2]',
        model: 'openai/gpt-4.1',
        replacement: 'openai/gpt-5.5',
      },
    ]);
  });

  it('returns nothing for active, custom and unknown models', () => {
    expect(
      findDeprecatedModels({
        ai: ai({ defaultModel: 'openai/gpt-5.5', routers: { mine: { model: 'acme/custom' } } }),
        agents: [agent('support', { default: 'openai/gpt-5.4-mini', options: [] })],
      }),
    ).toEqual([]);
  });

  it('leaves out the replacement when the catalog names none', () => {
    expect(
      findDeprecatedModels({ ai: ai({ speechModel: 'mistral/voxtral-mini-tts-latest' }) }),
    ).toEqual([{ path: 'ai.speechModel', model: 'mistral/voxtral-mini-tts-latest' }]);
  });
});
