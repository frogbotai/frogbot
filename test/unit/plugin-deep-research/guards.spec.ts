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
  it("leaves every agent's tools as the agent lists them", () => {
    const plugin = deepResearchPlugin({ search: () => Promise.resolve({}) });
    const agents = [{ slug: 'helper', tools: [] }, { slug: 'writer' }];
    const config = plugin({
      collections: [
        { slug: 'users', auth: true, fields: [] },
        { slug: 'files', file: true, fields: [] },
      ],
      ai: { defaultModel: 'test/chat' },
      agents,
    } as never) as { agents?: unknown };

    expect(config.agents).toBe(agents);
  });

  it("keeps its settings in the runs collection's custom for the tools to read", () => {
    const plugin = deepResearchPlugin({
      search: () => Promise.resolve({}),
      folder: ' Notes ',
      maxActiveRuns: 4,
    });

    const config = plugin({
      collections: [
        { slug: 'members', auth: true, fields: [] },
        { slug: 'files', file: true, fields: [] },
      ],
      ai: { defaultModel: 'test/chat' },
      custom: { other: true },
    } as never) as { custom?: unknown; collections: Array<{ slug: string; custom?: unknown }> };

    expect(config.custom).toEqual({ other: true });
    expect(config.collections.find(({ slug }) => slug === 'deep-research-runs')?.custom).toEqual({
      'plugin-deep-research': { folder: 'Notes', maxActiveRuns: 4, users: 'members' },
    });
  });

  it.each([0, -1, 1.5, Number.NaN, 'big'])(
    'fails the config when maxOutputTokens is %s',
    (value) => {
      const plugin = deepResearchPlugin({
        search: () => Promise.resolve({}),
        maxOutputTokens: value as number,
      });

      const config = {
        collections: [
          { slug: 'users', auth: true, fields: [] },
          { slug: 'files', file: true, fields: [] },
        ],
        ai: { defaultModel: 'test/chat' },
      } as never;

      expect(() => plugin(config)).toThrow(
        '[plugin-deep-research] maxOutputTokens must be a whole number of at least 1.',
      );
    },
  );

  it('accepts any whole maxOutputTokens of at least 1, with no upper bound', () => {
    for (const maxOutputTokens of [1, 32_000, 10_000_000]) {
      const plugin = deepResearchPlugin({ search: () => Promise.resolve({}), maxOutputTokens });
      const config = {
        collections: [
          { slug: 'users', auth: true, fields: [] },
          { slug: 'files', file: true, fields: [] },
        ],
        ai: { defaultModel: 'test/chat' },
      } as never;

      expect(() => plugin(config)).not.toThrow();
    }
  });

  it("passes maxOutputTokens from the plugin options to the run's report call", async () => {
    const plugin = deepResearchPlugin({
      search: () => Promise.resolve([{ url: 'http://127.0.0.1:9/a', title: 'A', text: 't' }]),
      breadth: 1,
      depth: 1,
      maxOutputTokens: 32_000,
    });

    const config = plugin({
      collections: [
        { slug: 'users', auth: true, fields: [] },
        { slug: 'files', file: true, fields: [] },
      ],
      ai: { defaultModel: 'test/chat' },
    } as never) as {
      jobs: { tasks: Array<{ slug: string; handler: (args: unknown) => Promise<unknown> }> };
    };

    const task = config.jobs.tasks.find((each) => each.slug.includes('research'));
    const reportCalls: Array<Record<string, unknown>> = [];
    const generateText = (args: { prompt: string }) => {
      if (args.prompt.startsWith('Write a detailed')) {
        reportCalls.push(args);

        return Promise.reject(new Error('stop after the report call'));
      }

      return Promise.resolve({
        output: args.prompt.startsWith('Write at most')
          ? { queries: [{ query: 'q', goal: 'g' }] }
          : { learnings: ['l'], followUps: [] },
      });
    };

    const run = { id: 'r', status: 'running', user: 1, question: 'q', title: 'T' };
    const req = {
      frogbot: {
        config: { chat: { enabled: false } },
        findByID: () => Promise.resolve(run),
        find: () => Promise.resolve({ docs: [run] }),
        update: () => Promise.resolve({}),
        generateText,
        logger: { warn: () => undefined, error: () => undefined },
      },
    } as Record<string, unknown> & { frogbot: Record<string, unknown> };

    req.frogbot.createRequest = () => Promise.resolve(req);

    await task?.handler({ input: { run: 'r' }, req });

    expect(reportCalls).toHaveLength(1);
    expect(reportCalls[0].maxOutputTokens).toBe(32_000);
  });

  it('keeps its cards in the import map when no agent lists the tools', () => {
    const plugin = deepResearchPlugin({ search: () => Promise.resolve({}) });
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
