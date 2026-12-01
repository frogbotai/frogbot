import type { AgentConfig } from 'frogbot';

export const assistant: AgentConfig = {
  slug: 'assistant',
  model: 'openai/gpt-6-luna',
  instructions: 'You are a concise and friendly assistant.',
  access: () => true,
};
