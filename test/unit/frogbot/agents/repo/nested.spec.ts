import type { ModelMessage } from 'ai';
import { describe, expect, it, vi } from 'vitest';

import {
  deliveredIn,
  formatNested,
  nestedInstructions,
} from '../../../../../packages/frogbot/src/agents/repo/nested.js';
import { CWD, fakeRepo } from './fakeRepo.js';

vi.mock('../../../../../packages/frogbot/src/vm/operations.js', () => ({
  connectedDriver: vi.fn(() => Promise.resolve({ cwd: '/workspace' })),
}));

const tree = {
  'AGENTS.md': 'root rules',
  'packages/AGENTS.md': 'packages rules',
  'packages/app/CLAUDE.md': 'app claude rules',
  'packages/app/src/AGENTS.md': 'src agents rules',
  'packages/app/src/CLAUDE.md': 'src claude rules',
  'packages/app/src/index.ts': 'code',
};

async function nested(path: string, extra: { directory?: boolean; delivered?: Set<string> } = {}) {
  const repo = fakeRepo(tree);

  await repo.ready;

  return nestedInstructions({ req: repo.req, vmId: 'vm-1', path, overrideAccess: false, ...extra });
}

function toolResult(text: string): ModelMessage {
  return {
    role: 'tool',
    content: [
      {
        type: 'tool-result',
        toolCallId: 'c1',
        toolName: 'read',
        output: { type: 'content', value: [{ type: 'text', text }] },
      },
    ],
  };
}

describe('nestedInstructions', () => {
  it('walks from the file’s folder up to, not including, the root, nearest last, AGENTS.md before CLAUDE.md', async () => {
    const files = await nested('packages/app/src/index.ts');

    expect(files.map(({ path, text }) => [path, text])).toEqual([
      ['packages/AGENTS.md', 'packages rules'],
      ['packages/app/CLAUDE.md', 'app claude rules'],
      ['packages/app/src/AGENTS.md', 'src agents rules'],
    ]);
  });

  it('takes an absolute path inside the root the same way, and none outside it or at it', async () => {
    expect((await nested(`${CWD}/packages/app/x.ts`)).map(({ path }) => path)).toEqual([
      'packages/AGENTS.md',
      'packages/app/CLAUDE.md',
    ]);
    expect(await nested('/etc/passwd')).toEqual([]);
    expect(await nested('../outside/AGENTS.md')).toEqual([]);
    expect(await nested('README.md')).toEqual([]);
  });

  it('starts at a read folder itself, and never returns the file that was read', async () => {
    expect((await nested('packages', { directory: true })).map(({ path }) => path)).toEqual([
      'packages/AGENTS.md',
    ]);
    expect((await nested('packages/AGENTS.md')).map(({ path }) => path)).toEqual([]);
  });

  it('leaves out a file already delivered with the same hash, and sends it again once it changes', async () => {
    const [first] = await nested('packages/x.ts');
    const delivered = deliveredIn([toolResult(`Read file x\n\n${formatNested(first)}`)]);

    expect(await nested('packages/x.ts', { delivered })).toEqual([]);

    const repo = fakeRepo(tree);

    await repo.ready;
    await repo.put('packages/AGENTS.md', 'changed');

    const again = await nestedInstructions({
      req: repo.req,
      vmId: 'vm-1',
      path: 'packages/x.ts',
      overrideAccess: false,
      delivered,
    });

    expect(again.map(({ text }) => text)).toEqual(['changed']);
  });
});

describe('formatNested', () => {
  it('fences the text with a tag from its hash, so it reads the same every turn', () => {
    const file = { path: 'src/AGENTS.md', text: 'rules\n', sha256: 'ab'.repeat(32) };

    expect(formatNested(file)).toBe(formatNested(file));
    expect(formatNested(file)).toMatch(
      new RegExp(
        `^<repository-context-${'ab'.repeat(6)} path="src/AGENTS.md" sha256="${'ab'.repeat(32)}">\\n`,
      ),
    );
  });
});

describe('deliveredIn', () => {
  it('counts only tool results, not text a person sent', () => {
    const fence = formatNested({ path: 'a/AGENTS.md', text: 't', sha256: 'cd'.repeat(32) });

    expect(deliveredIn([{ role: 'user', content: fence }]).size).toBe(0);
    expect(deliveredIn([toolResult(fence)]).size).toBe(1);
  });
});
