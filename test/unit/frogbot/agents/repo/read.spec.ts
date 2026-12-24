import type { ModelMessage } from 'ai';
import { describe, expect, it, vi } from 'vitest';

import { toAISDKTools } from '../../../../../packages/frogbot/src/agents/tools.js';
import { setToolCallInfo } from '../../../../../packages/frogbot/src/tools/callInfo.js';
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

async function readWith(path: string, info?: { repoContext: boolean; messages?: ModelMessage[] }) {
  const repo = fakeRepo({
    'AGENTS.md': 'root',
    'src/AGENTS.md': 'src rules',
    'src/a.ts': 'one\ntwo',
  });

  await repo.ready;

  const tool = read();
  const ctx = {
    req: repo.req,
    agent: { slug: 'coder', runId: 'r', chatId: 'c' },
    overrideAccess: false,
  };

  if (info) {
    setToolCallInfo(ctx, { messages: info.messages ?? [], repoContext: info.repoContext });
  }

  const output = await tool.execute({ path }, ctx);

  return { output, text: (tool.modelOutput!(output) as { text: string }).text };
}

describe('read with repo context', () => {
  it('adds the folder’s AGENTS.md under the file, fenced, and records it on the output', async () => {
    const { output, text } = await readWith('src/a.ts', { repoContext: true });

    expect(output.instructions?.map(({ path }) => path)).toEqual(['src/AGENTS.md']);
    expect(text).toMatch(
      /^Read file src\/a\.ts, lines 1-2\.\n1: one\n2: two\n\n<repository-context-[0-9a-f]{12} path="src\/AGENTS\.md"/,
    );
    expect(text).toContain('src rules');
    expect(text).not.toContain('root');
  });

  it('adds it once a window: a file already in the step’s tool results is left out', async () => {
    const { text: first } = await readWith('src/a.ts', { repoContext: true });
    const messages: ModelMessage[] = [
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'c',
            toolName: 'read',
            output: { type: 'text', value: first },
          },
        ],
      },
    ];

    const { output } = await readWith('src/a.ts', { repoContext: true, messages });

    expect(output.instructions).toBeUndefined();
  });

  it('adds nothing with repoContext off or outside an agent run', async () => {
    expect(
      (await readWith('src/a.ts', { repoContext: false })).output.instructions,
    ).toBeUndefined();
    expect((await readWith('src/a.ts')).output.instructions).toBeUndefined();
  });

  it('still reads when the lookup fails, and logs why', async () => {
    const { connectedDriver } =
      await import('../../../../../packages/frogbot/src/vm/operations.js');

    vi.mocked(connectedDriver).mockRejectedValueOnce(new Error('driver gone'));

    const { output } = await readWith('src/a.ts', { repoContext: true });

    expect(output.type).toBe('text');
    expect(output.instructions).toBeUndefined();
  });

  it('sends the folder’s instructions whole after a full page, and a 100 KiB AGENTS.md whole', async () => {
    const page = Array.from({ length: 2000 }, (_, index) => `line ${index}`).join('\n');
    const big = `${'x'.repeat(100)}\n`.repeat(1024) + 'END-OF-RULES';
    const repo = fakeRepo({ 'src/AGENTS.md': big, 'src/big.ts': page });

    await repo.ready;

    const tools = toAISDKTools([read()], { repoContext: true });
    const ctx = {
      req: repo.req,
      agent: { slug: 'coder', runId: 'r', chatId: 'c' },
      overrideAccess: false,
    };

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

    const tools = toAISDKTools([read()], { repoContext: true });
    const ctx = {
      req: repo.req,
      agent: { slug: 'coder', runId: 'r', chatId: 'c' },
      overrideAccess: false,
    };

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
