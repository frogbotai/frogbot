import type { AgentConfig } from 'frogbot';

/**
 * The chat on the home screen. It starts on the app's cheap default model, and people can pick
 * any model the app allows them.
 */
export const assistant: AgentConfig = {
  slug: 'assistant',
  model: { options: '*' },
  instructions: 'You are a concise and friendly assistant.',
  access: ({ req }) => Boolean(req.user),
};
