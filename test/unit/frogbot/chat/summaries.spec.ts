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

const text: RunPart = { type: 'text' };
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

  it('piles calls by tool in first-appearance order, joins them and capitalizes the line', () => {
    expect(summarize(parts)).toEqual({ 'a+6': 'Read 3 pages, ran a command, Fetch URL ×2' });
  });

  it('reads per-language summaries and labels in the reader’s language', () => {
    expect(summarize(parts, 'de')).toEqual({
      'a+6': '3 Seiten gelesen, einen Befehl ausgeführt, URL abrufen ×2',
    });
  });

  it('gives each summary only its own tool’s calls, with output once they finish', () => {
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
      expect.objectContaining({ calls: [{ input: 'x', output: 1 }, { input: { id: 'c' } }] }),
    );
  });

  it('splits a run at failed, denied and approval-waiting calls, and at tools with a card', () => {
    const card = tool('write_todos', { component: '@frogbotai/ui/chat#TodoToolRender' });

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

  it('ignores step starts and sources inside a run', () => {
    const runs = partRuns({
      parts: [
        call('bash', 'a'),
        { type: 'source-document' },
        { type: 'step-start' },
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
    const logger = { error: vi.fn() };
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

    expect(result).toEqual({ 'a+2': 'Broken tool ×2' });
    expect(logger.error).toHaveBeenCalledOnce();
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
    ).toEqual({ 'a+1': 'Github_search' });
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

  it('sends a transient summary when text closes a run, and again only when it changes', async () => {
    const out = await run([
      { type: 'start' },
      ...toolCall('read_page', 'a'),
      ...toolCall('read_page', 'b'),
      { type: 'text-start', id: 't1' },
      { type: 'text-end', id: 't1' },
      ...toolCall('bash', 'c'),
      { type: 'finish' },
    ]);

    const types = out.map((chunk) => chunk.type);

    expect(types.indexOf('data-summary')).toBeLessThan(types.indexOf('text-start'));
    expect(out.filter((chunk) => chunk.type === 'data-summary')).toEqual([
      { type: 'data-summary', data: { key: 'a+2', text: 'Read 2 pages' }, transient: true },
      { type: 'data-summary', data: { key: 'c+1', text: 'Ran a command' }, transient: true },
    ]);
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

    expect(summaries).toEqual([{ key: 'a+2', text: 'Read 2 pages' }]);
  });
});
