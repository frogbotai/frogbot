import type { LanguageModelV4GenerateResult, LanguageModelV4Prompt } from '@ai-sdk/provider';
import { generateText } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import {
  MAX_TOOL_OUTPUT_BYTES,
  MAX_TOOL_OUTPUT_LINES,
  toAISDKTools,
  toAISDKToolsContext,
  type ToolActivity,
  type ToolStartSink,
} from '../../../../packages/frogbot/src/agents/tools.js';
import { frogbotError } from '../../../../packages/frogbot/src/errors/catalog.js';
import type { AnyTool, Tool, ToolCtx } from '../../../../packages/frogbot/src/tools/types.js';

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 1, text: 1, reasoning: undefined },
};

const ctx = {} as ToolCtx;

function lookup(
  execute: (input: unknown, ctx: ToolCtx) => unknown,
  maxOutput?: Tool['maxOutput'],
): AnyTool {
  return {
    slug: 'lookup',
    description: 'Look something up',
    inputSchema: z.object({}),
    execute,
    ...(maxOutput !== undefined && { maxOutput }),
  };
}

async function modelSees(
  tool: AnyTool,
  onToolActivity?: (activity: ToolActivity) => void,
  onToolStart?: ToolStartSink,
): Promise<unknown> {
  const prompts: LanguageModelV4Prompt[] = [];
  const model = new MockLanguageModelV4({
    doGenerate: ({ prompt }) => {
      prompts.push(prompt);

      return Promise.resolve<LanguageModelV4GenerateResult>(
        prompts.length === 1
          ? {
              content: [
                { type: 'tool-call', toolCallId: 'call-1', toolName: 'lookup', input: '{}' },
              ],
              finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
              usage,
              warnings: [],
            }
          : {
              content: [{ type: 'text', text: 'Done' }],
              finishReason: { unified: 'stop', raw: 'stop' },
              usage,
              warnings: [],
            },
      );
    },
  });

  await generateText({
    model,
    prompt: 'Look it up',
    tools: toAISDKTools([tool]),
    toolsContext: toAISDKToolsContext([tool], ctx, { onToolActivity, onToolStart }),
    stopWhen: ({ steps }) => steps.length === 2,
  });

  const result = prompts[1]
    ?.flatMap((message) => (message.role === 'tool' ? message.content : []))
    .find((part) => part.type === 'tool-result');

  return result?.output;
}

function numbered(count: number, line = (index: number) => `line ${index + 1}`): string {
  return Array.from({ length: count }, (_, index) => line(index)).join('\n');
}

describe('toAISDKTools output cap', () => {
  it('sends a result within the limits unchanged', async () => {
    const text = numbered(MAX_TOOL_OUTPUT_LINES);

    await expect(modelSees(lookup(() => text))).resolves.toEqual({ type: 'text', value: text });
    await expect(modelSees(lookup(() => ({ found: [1, 2] })))).resolves.toEqual({
      type: 'json',
      value: { found: [1, 2] },
    });
  });

  it('cuts a result past the line limit to the leading lines', async () => {
    const output = await modelSees(lookup(() => numbered(MAX_TOOL_OUTPUT_LINES + 500)));

    expect(output).toEqual({
      type: 'text',
      value: `${numbered(MAX_TOOL_OUTPUT_LINES)}\n[showing lines 1-2000 of 2500; output truncated]`,
    });
  });

  it('cuts a result past the byte limit inside the crossing line, on a UTF-8 boundary', async () => {
    const line = 'ü'.repeat(99);
    const output = (await modelSees(lookup(() => numbered(400, () => line)))) as {
      value: string;
    };

    const whole = Math.floor((MAX_TOOL_OUTPUT_BYTES + 1) / (Buffer.byteLength(line) + 1));
    const kept = output.value.slice(0, output.value.lastIndexOf('\n'));
    const last = kept.slice(kept.lastIndexOf('\n') + 1);

    expect(kept.startsWith(numbered(whole, () => line))).toBe(true);
    expect(
      output.value.endsWith(
        `[showing lines 1-${whole + 1} of 400, line ${whole + 1} cut; output truncated]`,
      ),
    ).toBe(true);
    expect(last).toMatch(/^ü+$/);
    expect(Buffer.byteLength(kept)).toBeLessThanOrEqual(MAX_TOOL_OUTPUT_BYTES);
    expect(Buffer.byteLength(kept)).toBeGreaterThan(MAX_TOOL_OUTPUT_BYTES - 2);
  });

  it('keeps the start of a single line over the byte limit', async () => {
    const output = await modelSees(lookup(() => 'x'.repeat(MAX_TOOL_OUTPUT_BYTES + 1)));

    expect(output).toEqual({
      type: 'text',
      value: `${'x'.repeat(MAX_TOOL_OUTPUT_BYTES)}\n[showing lines 1-1 of 1, line 1 cut; output truncated]`,
    });
  });

  it('never splits a multi-byte character when cutting a line', async () => {
    const output = (await modelSees(lookup(() => '😀'.repeat(MAX_TOOL_OUTPUT_BYTES)))) as {
      value: string;
    };

    const kept = output.value.slice(0, output.value.lastIndexOf('\n'));

    expect(kept).toBe('😀'.repeat(MAX_TOOL_OUTPUT_BYTES / 4));
  });

  it('keeps the start of a long string field in a JSON result (fetchPage shape)', async () => {
    const content = Array.from({ length: 4000 }, (_, i) => `Line ${i} of the page.`).join('\n');
    const output = await modelSees(
      lookup(() => ({ url: 'https://example.com', status: 200, title: 'Docs', content })),
    );

    expect(JSON.stringify(output)).toContain('Line 0 of the page.');
  });

  it('cuts a large JSON result at whole lines of its indented form', async () => {
    const output = await modelSees(
      lookup(() => ({ rows: Array.from({ length: 3000 }, (_, i) => i) })),
    );

    expect(output).toEqual({
      type: 'text',
      value: `{\n  "rows": [\n${numbered(1998, (index) => `    ${index},`)}\n[showing lines 1-2000 of 3004; output truncated]`,
    });
  });

  it("applies a tool's own limits", async () => {
    const output = await modelSees(lookup(() => numbered(10), { lines: 3 }));

    expect(output).toEqual({
      type: 'text',
      value: `${numbered(3)}\n[showing lines 1-3 of 10; output truncated]`,
    });
  });

  it('sends the whole result when a tool turns the cap off', async () => {
    const text = numbered(MAX_TOOL_OUTPUT_LINES + 1);

    await expect(modelSees(lookup(() => text, false))).resolves.toEqual({
      type: 'text',
      value: text,
    });
  });

  it('sends a thrown error whole', async () => {
    const error = new Error(numbered(MAX_TOOL_OUTPUT_LINES + 1));

    await expect(
      modelSees(
        lookup(() => {
          throw error;
        }),
      ),
    ).resolves.toEqual({ type: 'error-text', value: `internal: ${error.message}` });
  });

  it('shows the model a FrogBot error as its code, detail and problem', async () => {
    const error = frogbotError('memory.scope-full', {
      detail: "Memory scope 'me' is full.",
      data: { scope: 'me', max: 3 },
    });

    const seen = await modelSees(
      lookup(() => {
        throw error;
      }),
    );

    const [line, json] = (seen as { value: string }).value.split('\n');

    expect(line).toBe("memory.scope-full: Memory scope 'me' is full.");
    expect(JSON.parse(json)).toMatchObject({
      code: 'memory.scope-full',
      status: 409,
      hint: expect.any(String),
      data: { scope: 'me', max: 3 },
    });
  });
});

describe('toAISDKTools modelOutput', () => {
  function render(modelOutput: Tool['modelOutput'], maxOutput?: Tool['maxOutput']): AnyTool {
    return {
      slug: 'lookup',
      description: 'Look something up',
      inputSchema: z.object({}),
      execute: () => ({ id: 'file:7', filename: 'frame.png', width: 1568 }),
      modelOutput,
      ...(maxOutput !== undefined && { maxOutput }),
    };
  }

  it('sends its text and a pointer part per file in place of the result', async () => {
    const seen = await modelSees(
      render((output: { id: string; filename: string }) => ({
        text: `Rendered ${output.filename}.`,
        files: [output.id],
      })),
    );

    expect(seen).toEqual({
      type: 'content',
      value: [
        { type: 'text', text: 'Rendered frame.png.' },
        { type: 'custom', providerOptions: { frogbot: { file: 'file:7' } } },
      ],
    });
  });

  it("cuts its text with the tool's maxOutput, and not when the cap is off", async () => {
    const text = numbered(5);
    const shown = () => ({ text });

    await expect(modelSees(render(shown, { lines: 2 }))).resolves.toEqual({
      type: 'content',
      value: [{ type: 'text', text: `${numbered(2)}\n[showing lines 1-2 of 5; output truncated]` }],
    });
    await expect(modelSees(render(shown, false))).resolves.toEqual({
      type: 'content',
      value: [{ type: 'text', text }],
    });
  });

  it('sends the capped result when modelOutput throws, as on a result saved in an older shape', async () => {
    const seen = await modelSees(
      render(() => {
        throw new Error('No such field.');
      }),
    );

    expect(seen).toEqual({
      type: 'json',
      value: { id: 'file:7', filename: 'frame.png', width: 1568 },
    });
  });

  it.each([
    ['text missing', () => ({ text: undefined })],
    ['files not an array', () => ({ text: 'ok', files: 'file:7' })],
    ['a file not a string', () => ({ text: 'ok', files: [7] })],
    ['no object', () => undefined],
  ])('sends the capped result when modelOutput returns another shape: %s', async (_, shape) => {
    const seen = await modelSees(render(shape as unknown as Tool['modelOutput']));

    expect(seen).toEqual({
      type: 'json',
      value: { id: 'file:7', filename: 'frame.png', width: 1568 },
    });
  });
});

describe('toAISDKTools key order', () => {
  const live = { url: '/a', title: 'A', rows: [{ name: 'x', id: 1 }], content: 'long '.repeat(50) };
  const stored = { url: '/a', rows: [{ id: 1, name: 'x' }], title: 'A', content: live.content };

  it.each([
    ['whole', {}],
    ['cut', { maxOutput: { bytes: 100 } }],
    ['modelOutput', { modelOutput: (output: unknown) => ({ text: JSON.stringify(output) }) }],
  ])('shows the model the same bytes before and after a jsonb reload: %s', async (_, options) => {
    const [first, reloaded] = await Promise.all(
      [live, stored].map((output) => modelSees({ ...lookup(() => output), ...options } as AnyTool)),
    );

    expect(JSON.stringify(first)).toBe(JSON.stringify(reloaded));
    expect(JSON.stringify(first)).toContain('title');
  });

  class Row {
    title = 'A';
    id = 1;
  }

  class Doc extends Row {
    label() {
      return `${this.title} #${this.id}`;
    }
  }

  it.each([
    ['modelOutput', Row, { modelOutput: (output: unknown) => ({ text: JSON.stringify(output) }) }],
    ['maxOutput: false', Doc, { maxOutput: false as const }],
  ])('shows a class instance as the same bytes after a reload: %s', async (_, Item, options) => {
    const [first, reloaded] = await Promise.all(
      [{ rows: [new Item()] }, { rows: [{ id: 1, title: 'A' }] }].map((output) =>
        modelSees({ ...lookup(() => output), ...options } as AnyTool),
      ),
    );

    expect(JSON.stringify(first)).toBe(JSON.stringify(reloaded));
    expect(JSON.stringify(first)).toContain('title');
  });

  it('gives modelOutput the live methods and dates of a result', async () => {
    const seen = await modelSees({
      ...lookup(() => ({ doc: new Doc(), at: new Date(0) })),
      modelOutput: ({ doc, at }: { doc: Doc; at: Date }) => ({
        text: `${doc.label()} ${at.getTime()}`,
      }),
    } as AnyTool);

    expect(seen).toEqual({ type: 'content', value: [{ type: 'text', text: 'A #1 0' }] });
  });
});

describe('toAISDKTools context', () => {
  it("passes the run's abort signal and the call's ID to execute", async () => {
    const controller = new AbortController();
    let seen: ToolCtx | undefined;
    const tool = lookup(() => 'ok');

    (tool as Tool).execute = (_input, toolCtx) => {
      seen = toolCtx;

      return 'ok';
    };

    const model = new MockLanguageModelV4({
      doGenerate: () =>
        Promise.resolve<LanguageModelV4GenerateResult>({
          content: [{ type: 'tool-call', toolCallId: 'call-1', toolName: 'lookup', input: '{}' }],
          finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
          usage,
          warnings: [],
        }),
    });

    await generateText({
      model,
      prompt: 'Look it up',
      tools: toAISDKTools([tool]),
      toolsContext: toAISDKToolsContext([tool], { ...ctx, overrideAccess: false }),
      abortSignal: controller.signal,
      stopWhen: ({ steps }) => steps.length === 1,
    });

    expect(seen?.overrideAccess).toBe(false);
    expect(seen?.agent.toolCallId).toBe('call-1');
    expect(seen?.abortSignal).toBeInstanceOf(AbortSignal);

    controller.abort();

    expect(seen?.abortSignal?.aborted).toBe(true);
  });
});

describe('toAISDKTools live output', () => {
  it('sends each delta with its offset before execute returns', async () => {
    const activity: ToolActivity[] = [];
    let seenBeforeReturn = 0;

    const seen = await modelSees(
      lookup((_input, toolCtx) => {
        toolCtx.output?.('line 1\n');
        toolCtx.heartbeat?.();
        toolCtx.output?.('line 2\n');
        seenBeforeReturn = activity.length;

        return 'Build passed.';
      }),
      (entry) => activity.push(entry),
    );

    expect(seenBeforeReturn).toBe(4);
    expect(activity).toEqual([
      { toolCallId: 'call-1', state: 'start' },
      { toolCallId: 'call-1', offset: 0, delta: 'line 1\n' },
      { toolCallId: 'call-1' },
      { toolCallId: 'call-1', offset: 7, delta: 'line 2\n' },
      { toolCallId: 'call-1', state: 'end' },
    ]);
    expect(seen).toEqual({ type: 'text', value: 'Build passed.' });
  });

  it('caps only the returned value with maxOutput, never the live output', async () => {
    const activity: ToolActivity[] = [];
    const log = numbered(5);

    const seen = await modelSees(
      lookup(
        (_input, toolCtx) => {
          toolCtx.output?.(log);

          return log;
        },
        { lines: 2 },
      ),
      (entry) => activity.push(entry),
    );

    expect(activity.filter(({ delta }) => delta !== undefined)).toEqual([
      { toolCallId: 'call-1', offset: 0, delta: log },
    ]);
    expect(seen).toEqual({
      type: 'text',
      value: 'line 1\nline 2\n[showing lines 1-2 of 5; output truncated]',
    });
  });

  it('drops output sent after execute settles', async () => {
    const activity: ToolActivity[] = [];
    let late: ToolCtx['output'];

    await modelSees(
      lookup((_input, toolCtx) => {
        late = toolCtx.output;

        return 'ok';
      }),
      (entry) => activity.push(entry),
    );

    late?.('too late');

    expect(activity).toEqual([
      { toolCallId: 'call-1', state: 'start' },
      { toolCallId: 'call-1', state: 'end' },
    ]);
  });

  it('runs a call only once its start is recorded', async () => {
    let runs = 0;
    const calls: unknown[] = [];
    const tool = lookup(() => {
      runs++;

      return `run ${runs}, ${calls.length} recorded`;
    });

    const recorded = await modelSees(tool, undefined, (call) => {
      calls.push(call);

      return Promise.resolve();
    });

    expect(JSON.stringify(recorded)).toContain('run 1, 1 recorded');
    expect(calls).toEqual([{ toolCallId: 'call-1', toolName: 'lookup', input: {} }]);

    const refused = await modelSees(tool, undefined, () => Promise.reject(new Error('Not saved.')));

    expect(JSON.stringify(refused)).toContain('Not saved.');
    expect(runs).toBe(1);
  });

  it('maps an error thrown after output to a tool failure', async () => {
    const activity: ToolActivity[] = [];

    const seen = await modelSees(
      lookup((_input, toolCtx) => {
        toolCtx.output?.('compiling\n');

        throw new Error('Build failed.');
      }),
      (entry) => activity.push(entry),
    );

    expect(activity).toEqual([
      { toolCallId: 'call-1', state: 'start' },
      { toolCallId: 'call-1', offset: 0, delta: 'compiling\n' },
      { toolCallId: 'call-1', state: 'end' },
    ]);
    expect(seen).toEqual({ type: 'error-text', value: 'internal: Build failed.' });
  });

  it('gives output and heartbeat that do nothing outside a chat turn', async () => {
    const seen = await modelSees(
      lookup((_input, toolCtx) => {
        toolCtx.output?.('line 1\n');
        toolCtx.heartbeat?.();

        return typeof toolCtx.output === 'function' && typeof toolCtx.heartbeat === 'function';
      }),
    );

    expect(seen).toEqual({ type: 'json', value: true });
  });
});
