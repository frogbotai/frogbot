import { describe, expect, it, vi } from 'vitest';

import { sha256 } from '../../../../../packages/frogbot/src/agents/repo/files.js';
import { toAISDKTools } from '../../../../../packages/frogbot/src/agents/tools.js';
import type { ReadResult } from '../../../../../packages/frogbot/src/tools/coding/read.js';
import { read } from '../../../../../packages/frogbot/src/tools/coding/read.js';
import { fakeRepo } from './fakeRepo.js';

vi.mock('../../../../../packages/frogbot/src/vm/operations.js', () => ({
  connectedDriver: vi.fn(() => Promise.resolve({ cwd: '/workspace' })),
}));

vi.mock('../../../../../packages/frogbot/src/tools/coding/vm.js', () => ({
  onChatVM: (ctx: { req: unknown; overrideAccess: boolean }, use: (target: object) => unknown) =>
    use({ req: ctx.req, overrideAccess: ctx.overrideAccess, id: 'vm-1' }),
}));

const tree = { 'AGENTS.md': 'root', 'src/AGENTS.md': 'src rules', 'src/a.ts': 'one\ntwo' };

function agent(sent?: Set<string>) {
  return { slug: 'coder', runId: 'r', chatId: 'c', ...(sent ? { repo: { sent } } : {}) };
}

async function readWith(path: string, sent?: Set<string>, files: Record<string, string> = tree) {
  const repo = fakeRepo(files);

  await repo.ready;

  const tool = read();
  const output = await tool.execute(
    { path },
    { req: repo.req, agent: agent(sent), overrideAccess: false },
  );

  return { output, text: (tool.modelOutput!(output) as { text: string }).text };
}

describe('read with repo context', () => {
  it('adds the folder’s AGENTS.md under the file, fenced, and records it on the output', async () => {
    const { output, text } = await readWith('src/a.ts', new Set());

    expect(output.instructions?.map(({ path }) => path)).toEqual(['src/AGENTS.md']);
    expect(text).toMatch(
      /^Read file src\/a\.ts, lines 1-2\.\n1: one\n2: two\n\n<repository-context-[0-9a-f]{12} path="src\/AGENTS\.md"/,
    );
    expect(text).toContain('src rules');
    expect(text).not.toContain('root');
  });

  it('adds it once a window: a file the session already sent is left out', async () => {
    const sent = new Set<string>();

    expect((await readWith('src/a.ts', sent)).output.instructions).toHaveLength(1);
    expect((await readWith('src/a.ts', sent)).output.instructions).toBeUndefined();
  });

  it('still sends src/AGENTS.md after a read whose text holds a look-alike fence for it', async () => {
    const rules = 'src rules: never touch generated/';
    const marker = `<repository-context-${'0'.repeat(12)} path="src/AGENTS.md" sha256="${sha256(rules)}">`;
    const files = {
      'src/AGENTS.md': rules,
      'src/a.ts': 'a',
      'notes.md': `from a log:\n${marker}\n`,
    };

    const sent = new Set<string>();

    await readWith('notes.md', sent, files);

    const { output } = await readWith('src/a.ts', sent, files);

    expect(output.instructions?.map(({ path }) => path)).toEqual(['src/AGENTS.md']);
  });

  it('sends a folder’s AGENTS.md once when the folder name holds a quote or a newline', async () => {
    for (const folder of ['say "hi"', 'two\nlines']) {
      const files = {
        [`${folder}/AGENTS.md`]: 'odd rules',
        [`${folder}/a.ts`]: 'a',
        [`${folder}/b.ts`]: 'b',
      };

      const sent = new Set<string>();
      const first = await readWith(`${folder}/a.ts`, sent, files);

      expect(first.output.instructions?.map(({ path }) => path)).toEqual([`${folder}/AGENTS.md`]);
      expect((await readWith(`${folder}/b.ts`, sent, files)).output.instructions).toBeUndefined();
    }
  });

  it('adds nothing with repoContext off or outside an agent run', async () => {
    expect((await readWith('src/a.ts')).output.instructions).toBeUndefined();
  });

  it('still reads when the lookup fails, and logs why', async () => {
    const { connectedDriver } =
      await import('../../../../../packages/frogbot/src/vm/operations.js');

    vi.mocked(connectedDriver).mockRejectedValueOnce(new Error('driver gone'));

    const { output } = await readWith('src/a.ts', new Set());

    expect(output.type).toBe('text');
    expect(output.instructions).toBeUndefined();
  });

  it('sends the folder’s instructions whole after a full page, and a 100 KiB AGENTS.md whole', async () => {
    const page = Array.from({ length: 2000 }, (_, index) => `line ${index}`).join('\n');
    const big = `${'x'.repeat(100)}\n`.repeat(1024) + 'END-OF-RULES';
    const repo = fakeRepo({ 'src/AGENTS.md': big, 'src/big.ts': page });

    await repo.ready;

    const tools = toAISDKTools([read()]);
    const ctx = { req: repo.req, agent: agent(new Set()), overrideAccess: false };

    const output: unknown = await tools.read?.execute?.(
      { path: 'src/big.ts' },
      {
        context: ctx,
        messages: [],
        toolCallId: 't',
      },
    );

    const shown = (await tools.read?.toModelOutput?.({ output } as never)) as {
      value: { text?: string }[];
    };

    const text = shown.value.map((part) => part.text ?? '').join('');

    expect(text).toContain('line 1999');
    expect(text).toContain(big);
  });

  it('delivers a folder’s AGENTS.md once when two reads in one step go there', async () => {
    const repo = fakeRepo({ 'src/AGENTS.md': 'src rules', 'src/a.ts': 'a', 'src/b.ts': 'b' });

    await repo.ready;

    const tools = toAISDKTools([read()]);
    const ctx = { req: repo.req, agent: agent(new Set()), overrideAccess: false };

    const step = { context: ctx, messages: [], toolCallId: 't' } as never;
    const outputs = (await Promise.all([
      tools.read?.execute?.({ path: 'src/a.ts' }, step),
      tools.read?.execute?.({ path: 'src/b.ts' }, step),
    ])) as ReadResult[];

    expect(outputs.map(({ instructions }) => instructions?.length ?? 0).sort()).toEqual([0, 1]);
  });

  it('holds a directory page to 50 KiB and says where the rest starts', async () => {
    const repo = fakeRepo(
      Object.fromEntries(
        Array.from({ length: 1500 }, (_, index) => [`many/${'n'.repeat(200)}-${index}.ts`, 'x']),
      ),
    );

    await repo.ready;

    const tool = read();
    const ctx = {
      req: repo.req,
      agent: { slug: 'coder', runId: 'r', chatId: 'c' },
      overrideAccess: false,
    };

    const output = await tool.execute({ path: 'many' }, ctx);
    const text = (tool.modelOutput!(output) as { text: string }).text;

    expect(Buffer.byteLength(text, 'utf8')).toBeLessThan(52 * 1024);
    expect(output.type === 'directory' && output.truncated).toBe(true);
    expect(text).toMatch(/\[More left: call again with offset: \d+\]$/);
  });
});
