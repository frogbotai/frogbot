import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import {
  type RunPart,
  summarizeRuns,
} from '../../../../packages/frogbot/src/chat/turn/summaries.js';
import { memoryTools } from '../../../../packages/frogbot/src/memory/tools.js';
import type { AnyTool } from '../../../../packages/frogbot/src/tools/types.js';
import {
  hasOwnRow,
  partRuns as clientRuns,
  runKey as clientKey,
} from '../../../../packages/ui/src/chat/part-runs.js';

const i18n = { language: 'en', fallbackLanguage: 'en', t: (k: string) => k } as never;

const read: AnyTool = {
  slug: 'read_page',
  label: 'Read page',
  summary: ({ calls }) => `read ${calls.length} pages`,
  description: 'r',
  inputSchema: z.object({}),
  execute: () => ({}),
};

const pick: AnyTool = {
  slug: 'pick_element',
  label: 'Pick element',
  description: 'p',
  inputSchema: z.object({}),
  outputSchema: z.object({}),
  client: { kind: 'pick' },
} as AnyTool;

const call = (name: string, id: string, extra: Partial<RunPart> = {}): RunPart => ({
  type: `tool-${name}`,
  toolCallId: id,
  state: 'output-available',
  input: { query: id },
  output: 'ok',
  ...extra,
});

function keys(parts: RunPart[], tools: AnyTool[]) {
  const server = Object.keys(
    summarizeRuns({
      parts,
      tools: new Map(tools.map((t) => [t.slug, t])),
      i18n,
      logger: { error: vi.fn() } as never,
    }),
  );

  const client = clientRuns({ parts: parts as never, ownRow: (p) => hasOwnRow(p) })
    .map((r) => clientKey(r.calls))
    .filter(Boolean);

  return { server, client };
}

describe('server and client agree on run keys', () => {
  it('folds a finished client tool without a card into the run on both sides', () => {
    const r = keys(
      [
        { type: 'text', text: 'Done' },
        call('read_page', 'a'),
        call('pick_element', 'c'),
        call('read_page', 'b'),
        { type: 'text', text: 'Done' },
      ],
      [read, pick],
    );

    expect(r.client).toEqual(r.server);
  });

  it('gives a summary only calls whose input arrived, so it never throws on them', () => {
    const error = vi.fn();

    summarizeRuns({
      parts: [
        call('memory_search', 'm', {
          state: 'input-streaming',
          input: undefined,
          output: undefined,
        }),
        { type: 'text', text: 'Done' },
      ],
      tools: new Map(memoryTools.map((t) => [t.slug, t])),
      i18n,
      logger: { error } as never,
    });

    expect(error).not.toHaveBeenCalled();
  });

  it('keeps a client tool waiting for its output in its own row on both sides', () => {
    const waiting = call('pick_element', 'c', { state: 'input-available', output: undefined });
    const parts = [call('read_page', 'a'), waiting, call('read_page', 'b')];

    const server = Object.keys(
      summarizeRuns({
        parts,
        tools: new Map([read, pick].map((t) => [t.slug, t])),
        i18n,
        logger: { error: vi.fn() } as never,
      }),
    );

    const client = clientRuns({
      parts: parts as never,
      ownRow: (p) => hasOwnRow(p) || p.toolCallId === 'c',
    }).map((r) => clientKey(r.calls));

    expect(server).toEqual(['a+1', 'b+1']);
    expect(client).toEqual(server);
  });
});
