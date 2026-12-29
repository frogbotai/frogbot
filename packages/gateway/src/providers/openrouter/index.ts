import { createOpenRouter, type OpenRouterProviderSettings } from '@openrouter/ai-sdk-provider';

import { apiKeyProvider } from '../apiKeyProvider.js';

export const openrouterProvider = apiKeyProvider(
  (settings?: OpenRouterProviderSettings) =>
    createOpenRouter({ appName: 'FrogBot', appUrl: 'https://www.frogbot.ai', ...settings }),
  'OPENROUTER_API_KEY',
  'OPENROUTER_BASE_URL',
);
