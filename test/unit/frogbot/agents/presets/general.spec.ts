import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { general } from '../../../../../packages/frogbot/src/agents/presets/general.js';
import { documentArtifact } from '../../../../../packages/frogbot/src/artifacts/document.js';
import { pageArtifact } from '../../../../../packages/frogbot/src/artifacts/page.js';

describe('general', () => {
  it('offers every configured chat model and the document and page artifacts, without tools', () => {
    expect(general()).toEqual({
      model: { options: '*' },
      artifacts: [documentArtifact, pageArtifact],
      slug: 'general',
      instructions: 'You are a concise and helpful general assistant.',
    });
  });

  it('takes other artifact kinds, or none', () => {
    expect(general({ artifacts: [] }).artifacts).toEqual([]);
  });

  it('replaces the wildcard with an object model override', () => {
    const model = { default: 'openai/gpt-6-luna', options: ['openai/gpt-6-sol'] } as const;

    const agent = general({ model });

    expect(agent.model).toEqual(model);
  });

  it('applies optional overrides while preserving core-owned fields', () => {
    const tools = [
      { slug: 'search', description: 'Search', inputSchema: z.object({}), execute: () => [] },
    ];

    expect(
      general({
        slug: 'other',
        instructions: 'Other instructions',
        model: 'openai/gpt-6-sol',
        tools,
      }),
    ).toEqual({
      slug: 'general',
      instructions: 'You are a concise and helpful general assistant.',
      model: 'openai/gpt-6-sol',
      artifacts: [documentArtifact, pageArtifact],
      tools,
    });
  });
});
