import { describe, expect, it, vi } from 'vitest';

import { deepResearchTool } from '../../../packages/plugins/plugin-deep-research/src/tools.js';

function ctx(user: unknown, active = 0) {
  const create = vi.fn((_args: { data: Record<string, unknown> }) => Promise.resolve({ id: 7 }));
  const queue = vi.fn(() => Promise.resolve({ id: 1 }));
  const runByID = vi.fn(() => Promise.resolve());
  const count = vi.fn(() => Promise.resolve({ totalDocs: active }));

  return {
    create,
    ctx: {
      req: {
        user,
        frogbot: {
          count,
          create,
          jobs: { queue, runByID },
          config: {},
          logger: { error: vi.fn() },
        },
      },
      agent: { chatId: 3 },
    } as never,
  };
}

describe('deep_research start scope', () => {
  const tool = deepResearchTool({ defaultFolder: 'Research', maxActiveRuns: 2, users: 'users' });

  it('refuses a user from another auth collection', async () => {
    const { create, ctx: c } = ctx({ id: 1, collection: 'customers' });

    await expect(tool.execute({ question: 'q', title: 't' }, c)).rejects.toThrow(/users user/);
    expect(create).not.toHaveBeenCalled();
  });

  it('starts for a users user from chat and drops a blank folder', async () => {
    const { create, ctx: c } = ctx({ id: 1, collection: 'users' });

    await tool.execute({ question: 'q', title: 't', folder: ' \t ' }, c);

    expect(create.mock.calls[0][0].data).toEqual({
      title: 't',
      question: 'q',
      user: 1,
      chat: '3',
      status: 'queued',
    });
  });

  it('trims a padded folder name', async () => {
    const { create, ctx: c } = ctx({ id: 1, collection: 'users' });

    await tool.execute({ question: 'q', title: 't', folder: '  Notes ' }, c);

    expect(create.mock.calls[0][0].data.folder).toBe('Notes');
  });

  it('refuses a new run while the person already has the most runs going', async () => {
    const { create, ctx: c } = ctx({ id: 1, collection: 'users' }, 2);

    await expect(tool.execute({ question: 'q', title: 't' }, c)).rejects.toThrow(
      /already have 2 deep research runs going/,
    );
    expect(create).not.toHaveBeenCalled();
  });
});
