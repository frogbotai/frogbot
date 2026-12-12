import { documentArtifact } from '../../artifacts/document.js';
import { pageArtifact } from '../../artifacts/page.js';
import type { AgentConfig } from '../types.js';

const instructions = 'You are a concise and helpful general assistant.';

export function general(overrides: Partial<AgentConfig> = {}): AgentConfig {
  return {
    model: { options: '*' },
    artifacts: [documentArtifact, pageArtifact],
    ...overrides,
    slug: 'general',
    instructions,
  };
}
