// src/agents/supportAgent/index.ts
import type { AgentConfig } from 'frogbot';

import { instructions } from './system';

export const supportAgent: AgentConfig = {
  slug: 'support-agent',
  instructions,
};
