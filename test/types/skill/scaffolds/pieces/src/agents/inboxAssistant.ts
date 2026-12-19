// src/agents/inboxAssistant.ts
import type { AgentConfig } from 'frogbot';

import { gmail } from '../pieces/gmail';

export const inboxAssistant: AgentConfig = {
  slug: 'inbox-assistant',
  instructions: 'Find emails and write replies. Send only what the user asks you to send.',
  tools: [gmail.searchEmails, { ...gmail.send, approval: 'ask' }],
};
