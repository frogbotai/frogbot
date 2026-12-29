import type { UIMessageChunk } from 'ai';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import {
  partRuns,
  runKey,
  type RunPart,
  runSummaries,
  summarizeRuns,
} from '../../../../packages/frogbot/src/chat/turn/summaries.js';
import type { AnyTool, Tool } from '../../../../packages/frogbot/src/tools/types.js';
import type { FrogBotRequest } from '../../../../packages/frogbot/src/types/request.js';

type I18nClient = Parameters<typeof summarizeRuns>[0]['i18n'];

function i18n(language: string): I18nClient {
  return { language, fallbackLanguage: 'en', t: (key: string) => key } as I18nClient;
}

function tool(slug: string, extra: Partial<Tool> = {}): AnyTool {
  return { slug, description: slug, inputSchema: z.object({}), execute: () => ({}), ...extra };
}

const readPage = tool('read_page', {
  label: { en: 'Read page', de: 'Seite lesen' },
  summary: ({ calls, i18n: { language } }) =>
    language === 'de' ? `${calls.length} Seiten gelesen` : `read ${calls.length} pages`,
});

const bash = tool('bash', {
  label: 'Run command',
  summary: { en: 'ran a command', de: 'einen Befehl ausgeführt' },
});

const fetchUrl = tool('fetch_url', { label: { en: 'Fetch URL', de: 'URL abrufen' } });

const tools = new Map([readPage, bash, fetchUrl].map((entry) => [entry.slug, entry] as const));

function call(name: string, id: string, extra: Partial<RunPart> = {}): RunPart {
  return {
    type: `tool-${name}`,
    toolCallId: id,
    state: 'output-available',
    input: { id },
    output: 'ok',
    ...extra,
  };
}

const text: RunPart = { type: 'text', text: 'Done' };
const reasoning: RunPart = { type: 'reasoning' };

function summarize(parts: RunPart[], language = 'en', logger = { error: vi.fn() }) {
  return summarizeRuns({
    parts,
    tools,
    i18n: i18n(language),
    logger: logger as unknown as FrogBotRequest['frogbot']['logger'],
  });
}

describe('summarizeRuns', () => {
  const parts = [
    text,
    reasoning,
    call('read_page', 'a'),
    call('bash', 'b'),
    { type: 'step-start' },
    call('read_page', 'c'),
    call('fetch_url', 'd'),
    call('fetch_url', 'e'),
    call('read_page', 'f'),
    text,
  ];

  it('piles calls by tool in the order each tool first ran, lowercasing later piles', () => {
    expect(summarize(parts)).toEqual({ 'a+6': 'Read 3 pages, ran a command, used fetch URL ×2' });
  });

  it('reads per-language summaries and labels in the reader’s language', () => {
    expect(summarize(parts, 'de')).toEqual({
      'a+6': '3 Seiten gelesen, einen Befehl ausgeführt, used URL abrufen ×2',
    });
  });

  it('gives each summary only its own tool’s finished calls, with their output', () => {
    const summary = vi.fn(() => 'searched');
    const search = tool('search', { summary });

    summarizeRuns({
      parts: [
        call('search', 'a', { input: 'x', output: 1 }),
        call('bash', 'b'),
        call('search', 'c', { state: 'input-available', output: undefined }),
      ],
      tools: new Map([...tools, ['search', search]]),
      i18n: i18n('en'),
      logger: { error: vi.fn() } as unknown as FrogBotRequest['frogbot']['logger'],
    });

    expect(summary).toHaveBeenCalledWith(
      expect.objectContaining({ calls: [{ input: 'x', output: 1 }] }),
    );
  });

  it('makes no past-tense claim for a call still running or stopped before it finished', () => {
    expect(
      summarize([call('read_page', 'a', { state: 'input-available', output: undefined }), text]),
    ).toEqual({ 'a+1': 'Used read page' });
  });

  it('leaves failed command results out of folded summaries', () => {
    const result = summarize([
      call('bash', 'a', { output: { exit: 0 } }),
      call('bash', 'b', { output: { exit: 2 } }),
      call('bash', 'c', { output: { timeout: true } }),
      call('bash', 'd', { output: { signal: 'SIGKILL' } }),
      call('bash', 'e', { output: { exit: 0 } }),
    ]);

    expect(Object.keys(result)).toEqual(['a+1', 'e+1']);
  });

  it('splits a run at failed, denied and approval-waiting calls, and at interactive cards', () => {
    const card = tool('write_todos', {
      component: '@frogbotai/ui/chat#TodoToolRender',
      ownRow: true,
    });

    const result = summarizeRuns({
      parts: [
        call('bash', 'a'),
        call('bash', 'b', { state: 'output-error' }),
        call('bash', 'c'),
        call('bash', 'd', { state: 'output-denied' }),
        call('bash', 'e', { state: 'approval-requested', approval: {} }),
        call('bash', 'f', { state: 'approval-requested', approval: { isAutomatic: true } }),
        call('write_todos', 'g'),
        call('bash', 'h'),
      ],
      tools: new Map([...tools, ['write_todos', card]]),
      i18n: i18n('en'),
      logger: { error: vi.fn() } as unknown as FrogBotRequest['frogbot']['logger'],
    });

    expect(Object.keys(result)).toEqual(['a+1', 'c+1', 'f+1', 'h+1']);
  });

  it('folds a display card, keeps an interactive one out, and a client card out by default', () => {
    const results = tool('web_search', { component: '@frogbotai/ui/chat#WebSearchToolRender' });
    const pick = {
      slug: 'pick',
      description: 'Pick',
      inputSchema: z.object({}),
      outputSchema: z.object({}),
      component: '@frogbotai/ui/chat#Pick',
      client: { kind: 'pick' },
    } as AnyTool;

    const result = summarizeRuns({
      parts: [call('web_search', 'a'), call('bash', 'b'), call('pick', 'c'), call('bash', 'd')],
      tools: new Map([...tools, ['web_search', results], ['pick', pick]]),
      i18n: i18n('en'),
      logger: { warn: vi.fn() } as unknown as FrogBotRequest['frogbot']['logger'],
    });

    expect(Object.keys(result)).toEqual(['a+2', 'd+1']);
  });

  it('passes over whitespace-only text and empty thinking, so they neither join nor end a run', () => {
    expect(
      summarize([
        call('read_page', 'a'),
        { type: 'text', text: '\n\n' },
        { type: 'reasoning', text: '', state: 'done' },
        call('read_page', 'b'),
        text,
      ]),
    ).toEqual({ 'a+2': 'Read 2 pages' });
  });

  it('words the first three tools to run, then "and N more steps", each cut at 200 characters', () => {
    const long = tool('long', { summary: 'x'.repeat(250) });

    const result = summarizeRuns({
      parts: [
        call('long', 'a'),
        call('bash', 'b'),
        call('fetch_url', 'c', { input: { url: 'same' } }),
        call('fetch_url', 'd', { input: { url: 'same' } }),
        call('other', 'e'),
        call('other', 'f'),
      ],
      tools: new Map([...tools, ['long', long]]),
      i18n: i18n('en'),
      logger: { warn: vi.fn() } as unknown as FrogBotRequest['frogbot']['logger'],
    });

    expect(result['a+6']).toBe(
      `X${'x'.repeat(199)}…, ran a command, used fetch URL, and 2 more steps`,
    );
  });

  it('ignores step starts, sources and provider custom parts inside a run', () => {
    const runs = partRuns({
      parts: [
        call('bash', 'a'),
        { type: 'source-document' },
        { type: 'step-start' },
        { type: 'custom' },
        call('bash', 'b'),
      ],
      ownRow: () => false,
    });

    expect(runs.map(({ start, calls }) => ({ start, key: runKey(calls) }))).toEqual([
      { start: 0, key: 'a+2' },
    ]);
  });

  it('skips runs with only thinking, and keys each run by its first call and count', () => {
    expect(summarize([reasoning, text, call('bash', 'x'), reasoning, call('bash', 'y')])).toEqual({
      'x+2': 'Ran a command',
    });
  });

  it('falls back to the label and a count when a summary throws, and logs it', () => {
    const logger = { warn: vi.fn() };
    const broken = tool('broken', {
      label: 'Broken tool',
      summary: () => {
        throw new Error('nope');
      },
    });

    const result = summarizeRuns({
      parts: [call('broken', 'a'), call('broken', 'b')],
      tools: new Map([['broken', broken]]),
      i18n: i18n('en'),
      logger: logger as unknown as FrogBotRequest['frogbot']['logger'],
    });

    expect(result).toEqual({ 'a+2': 'Used broken tool ×2' });
    expect(logger.warn).toHaveBeenCalledOnce();
  });

  it('names an unknown tool, such as an MCP tool, by its name', () => {
    expect(
      summarize([
        {
          type: 'dynamic-tool',
          toolName: 'github_search',
          toolCallId: 'a',
          state: 'output-available',
        },
      ]),
    ).toEqual({ 'a+1': 'Used github_search' });
  });
});

describe('runSummaries', () => {
  const req = {
    i18n: i18n('en'),
    frogbot: { agents: {}, logger: { error: vi.fn() } },
  } as unknown as FrogBotRequest;

  async function run(chunks: UIMessageChunk[]) {
    const out: UIMessageChunk[] = [];
    const stream = new ReadableStream<UIMessageChunk>({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(chunk);

        controller.close();
      },
    }).pipeThrough(runSummaries({ req, tools: [readPage, bash] }));

    for await (const chunk of stream) out.push(chunk);

    return out;
  }

  const toolCall = (name: string, id: string): UIMessageChunk[] => [
    { type: 'tool-input-start', toolCallId: id, toolName: name },
    { type: 'tool-input-available', toolCallId: id, toolName: name, input: {} },
    { type: 'tool-output-available', toolCallId: id, output: 'ok' },
  ];

  it('sends a transient summary as each call ends and before the answer, and again only when it changes', async () => {
    const out = await run([
      { type: 'start' },
      ...toolCall('read_page', 'a'),
      ...toolCall('read_page', 'b'),
      { type: 'text-start', id: 't0' },
      { type: 'text-delta', id: 't0', delta: '\n\n' },
      { type: 'text-end', id: 't0' },
      ...toolCall('read_page', 'x'),
      { type: 'text-start', id: 't1' },
      { type: 'text-delta', id: 't1', delta: 'Found' },
      { type: 'text-delta', id: 't1', delta: ' it.' },
      { type: 'text-end', id: 't1' },
      ...toolCall('bash', 'c'),
      { type: 'finish' },
    ]);

    const types = out.map((chunk) => chunk.type);
    const answer = out.findIndex((chunk) => chunk.type === 'text-delta' && chunk.delta === 'Found');

    expect(types.indexOf('data-summary')).toBeLessThan(answer);
    expect(out.flatMap((chunk) => (chunk.type === 'data-summary' ? [chunk.data] : []))).toEqual([
      { key: 'a+1', text: 'Read 1 pages' },
      { key: 'a+2', text: 'Read 2 pages' },
      { key: 'a+3', text: 'Read 3 pages' },
      { key: 'c+1', text: 'Ran a command' },
    ]);
    expect(out.find((chunk) => chunk.type === 'data-summary')).toMatchObject({ transient: true });
  });

  it('continues a resumed message’s run and drops a reset step', async () => {
    const out = new ReadableStream<UIMessageChunk>({
      start(controller) {
        for (const chunk of [
          { type: 'start-step' },
          ...toolCall('bash', 'z'),
          { type: 'reset-step' },
          ...toolCall('read_page', 'b'),
          { type: 'finish' },
        ] as UIMessageChunk[]) {
          controller.enqueue(chunk);
        }

        controller.close();
      },
    }).pipeThrough(runSummaries({ req, tools: [readPage, bash], parts: [call('read_page', 'a')] }));

    const summaries: unknown[] = [];

    for await (const chunk of out) if (chunk.type === 'data-summary') summaries.push(chunk.data);

    expect(summaries.at(-1)).toEqual({ key: 'a+2', text: 'Read 2 pages' });
  });
});
