import { describe, expect, it, vi } from 'vitest';

import { deepResearchPlugin } from '../../../packages/plugins/plugin-deep-research/src/index.js';
import { searcher } from '../../../packages/plugins/plugin-deep-research/src/job.js';

const settings = {
  allowPrivateNetwork: false,
  breadth: 1,
  depth: 1,
  folder: 'Research',
  maxSearches: 10,
  model: 'test/chat' as never,
  store: { files: 'files', folders: 'folders', folderField: '_h_folders' },
  timeoutMinutes: 1,
  users: 'users',
};

describe('deep research guards', () => {
  it('fails the config when an agent already has a deep_research tool', () => {
    const plugin = deepResearchPlugin({ search: () => Promise.resolve({}) });
    const config = {
      collections: [
        { slug: 'users', auth: true, fields: [] },
        { slug: 'files', file: true, fields: [] },
      ],
      ai: { defaultModel: 'test/chat' },
      agents: [{ slug: 'helper', tools: [{ slug: 'deep_research' }] }],
    } as never;

    expect(() => plugin(config)).toThrow(/already has a tool named "deep_research"/);
  });

  it('keeps its cards in the import map when no agent gets the tools', () => {
    const plugin = deepResearchPlugin({ search: () => Promise.resolve({}), agents: [] });
    const config = plugin({
      collections: [
        { slug: 'users', auth: true, fields: [] },
        { slug: 'files', file: true, fields: [] },
      ],
      ai: { defaultModel: 'test/chat' },
      agents: [{ slug: 'helper' }],
    } as never) as { admin?: { dependencies?: Record<string, { path: string }> } };

    expect(Object.keys(config.admin?.dependencies ?? {})).toEqual([
      '@frogbotai/plugin-deep-research/client#DeepResearchCard',
      '@frogbotai/ui/chat#QuestionToolRender',
    ]);
  });

  it('retries a rate-limited search once', async () => {
    vi.useFakeTimers();
    const search = vi
      .fn()
      .mockRejectedValueOnce(new Error('Brave Search failed (429): rate limited'))
      .mockResolvedValueOnce({ web: { results: [] } });

    const run = searcher({ ...settings, search }, {} as never)('frogs');

    await vi.runAllTimersAsync();

    await expect(run).resolves.toEqual([]);
    expect(search).toHaveBeenCalledTimes(2);

    vi.useRealTimers();
  });

  it('does not retry other search errors', async () => {
    const search = vi.fn().mockRejectedValue(new Error('Brave Search failed (500)'));

    await expect(searcher({ ...settings, search }, {} as never)('frogs')).rejects.toThrow(/500/);
    expect(search).toHaveBeenCalledTimes(1);
  });
});
