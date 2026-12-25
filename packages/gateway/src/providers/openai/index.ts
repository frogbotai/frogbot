import { createOpenAI, type OpenAIProvider, type OpenAIProviderSettings } from '@ai-sdk/openai';

import type { ProviderDefinition } from '../types.js';
import { withOpenAIQuota } from './quota.js';

/**
 * Gateway config for the OpenAI provider. Same shape as `OpenAIProviderSettings`
 * from `@ai-sdk/openai`, but with `fetch` excluded
 * (custom fetch is an escape hatch via pre-built provider instances, not config).
 */
export type OpenAIConfig = Omit<OpenAIProviderSettings, 'fetch'>;

export const openaiProvider = {
  credentials: [{ apiKey: 'OPENAI_API_KEY' }],
  envVars: ['OPENAI_API_KEY', 'OPENAI_BASE_URL', 'OPENAI_ORGANIZATION', 'OPENAI_PROJECT'],
  fromEnv: (env) => {
    if (!env.OPENAI_API_KEY) return undefined;

    return {
      apiKey: env.OPENAI_API_KEY,
      ...(env.OPENAI_BASE_URL && { baseURL: env.OPENAI_BASE_URL }),
      ...(env.OPENAI_ORGANIZATION && { organization: env.OPENAI_ORGANIZATION }),
      ...(env.OPENAI_PROJECT && { project: env.OPENAI_PROJECT }),
    };
  },
  build: (cfg) => withOpenAIQuota(createOpenAI(cfg)),
} satisfies ProviderDefinition<OpenAIConfig, OpenAIProvider>;
