import type { Tool, ToolCtx } from 'frogbot';
import { describe, expect, it } from 'vitest';

import { driveTools } from '../../../packages/plugins/plugin-drive/src/tools.js';

const ctx = {
  req: { frogbot: { config: { custom: {} } }, user: { id: 1 } },
} as unknown as ToolCtx;

describe('driveTools without drivePlugin()', () => {
  it.each([
    ['drive_search', { query: 'kiwi' }],
    ['drive_save', { name: 'notes.md', content: 'Kiwi' }],
  ])('%s says it needs the plugin', async (slug, input) => {
    const tool = driveTools.find(
      (entry): entry is Tool => entry.slug === slug && 'execute' in entry,
    );

    await expect(tool?.execute(input, ctx)).rejects.toThrow(
      `${slug} needs drivePlugin() in plugins.`,
    );
  });
});
