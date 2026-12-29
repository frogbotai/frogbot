import { describe, expect, it, vi } from 'vitest';

import { loadRepoContext } from '../../../../../packages/frogbot/src/agents/repo/block.js';
import {
  MAX_REPO_FILE_BYTES,
  sha256,
} from '../../../../../packages/frogbot/src/agents/repo/files.js';
import { checkoutInstructions } from '../../../../../packages/frogbot/src/agents/repo/roots.js';
import type { FrogBotRequest } from '../../../../../packages/frogbot/src/types/request.js';
import { fakeRepo } from './fakeRepo.js';

vi.mock('../../../../../packages/frogbot/src/agents/repo/vm.js', () => ({
  runningChatVM: ({ req }: { req: FrogBotRequest }) =>
    Promise.resolve({ req, id: 'vm-1', overrideAccess: false }),
}));

describe('checkout instructions', () => {
  it('scopes each checkout to its path, including Git worktrees, even without a workspace rule', async () => {
    const repo = fakeRepo({
      'web/.git/HEAD': 'ref',
      'web/AGENTS.md': 'web rules',
      'web/CLAUDE.md': 'ignore',
      'web/src/.git/HEAD': 'ref',
      'web/src/AGENTS.md': 'nested rules',
      'library/AGENTS.md': 'unrelated',
      'api<dev>/.git': 'gitdir: ../.git/worktrees/api',
      'api<dev>/CLAUDE.md': 'api rules',
    });

    await repo.ready;

    const result = await loadRepoContext({
      req: repo.req,
      chatId: 'c',
      overrideAccess: false,
      appSkills: [],
    });

    expect(result?.checkouts).toEqual([
      { path: 'api<dev>/CLAUDE.md', sha256: sha256('api rules') },
      { path: 'web/AGENTS.md', sha256: sha256('web rules') },
    ]);
    expect(result?.text).toContain('These are the instructions for the folder "web".');
    expect(result?.text).toContain('path="api\\u003cdev\\u003e/CLAUDE.md"');
    expect(result?.text?.match(/<\/repository-context-[0-9a-f]{12}>/g)).toHaveLength(2);
    expect(repo.reads).not.toContain('web/CLAUDE.md');
    expect(repo.reads).not.toContain('library/AGENTS.md');
    expect(repo.reads).not.toContain('web/src/AGENTS.md');
  });

  it('ignores symlinks, unsafe entry names and a broken checkout, retaining healthy siblings', async () => {
    const repo = fakeRepo({ 'api/.git/HEAD': 'ref', 'api/AGENTS.md': 'api rules' });
    const files = (repo.req as FrogBotRequest).frogbot.vm.files;

    await repo.ready;

    const stat = vi.spyOn(files, 'stat').mockRejectedValueOnce(new Error('checkout offline'));
    const entry = { type: 'directory' as const, mtimeMs: 0, size: 0 };

    vi.spyOn(files, 'list').mockResolvedValueOnce([
      ...['.', '..', '.git', '/absolute', 'bad/path', 'a', 'api'].map((name) => ({
        ...entry,
        name,
      })),
      { ...entry, name: 'link', type: 'symlink' },
    ]);

    expect(await checkoutInstructions(repo.target)).toMatchObject([{ path: 'api/AGENTS.md' }]);
    expect(stat.mock.calls.map(([{ path }]) => path)).toEqual(['a/.git', 'api/.git']);
    expect(repo.warn).toHaveBeenCalledWith(expect.stringContaining('checkout offline'));
  });

  it('caps probes and the combined child text, logs omissions and leaves room for smaller siblings', async () => {
    const tree: Record<string, string> = {
      'a/AGENTS.md': 'a'.repeat(MAX_REPO_FILE_BYTES - 1),
      'b/AGENTS.md': 'skipped',
      'c/AGENTS.md': 'c',
    };

    for (let i = 0; i < 40; i++) tree['z' + i + '/.git/HEAD'] = 'ref';

    for (const name of ['a', 'b', 'c']) tree[name + '/.git/HEAD'] = 'ref';

    const repo = fakeRepo(tree);

    await repo.ready;
    const stat = vi.spyOn((repo.req as FrogBotRequest).frogbot.vm.files, 'stat');
    const files = await checkoutInstructions(repo.target);

    expect(files.map(({ path }) => path)).toEqual(['a/AGENTS.md', 'c/AGENTS.md']);
    expect(stat).toHaveBeenCalledTimes(32);
    expect(repo.warn).toHaveBeenCalledWith(expect.stringContaining('would exceed 1 MiB'));
    expect(repo.warn).toHaveBeenCalledWith(expect.stringContaining('first 32 folders'));
  });
});
