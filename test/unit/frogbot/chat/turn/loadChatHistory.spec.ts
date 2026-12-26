import type { UIMessage } from 'ai';
import type { Where } from 'payload';
import { describe, expect, it } from 'vitest';

import {
  beforeLatestCompaction,
  compactedHistory,
} from '../../../../../packages/frogbot/src/chat/compaction/history.js';
import { loadChatHistory } from '../../../../../packages/frogbot/src/chat/turn/messages.js';
import type { FrogBotRequest } from '../../../../../packages/frogbot/src/types/request.js';

type Row = {
  id: string;
  chat: number;
  role: 'user' | 'assistant';
  parts: UIMessage['parts'];
  status: 'active' | 'queued';
  createdAt: string;
};

type Compaction = { status?: string; summary?: string; keepFrom?: string };

const CHAT = 1;

const id = (index: number) => `message-${String(index).padStart(4, '0')}`;

function chat(length: number, minutes: (index: number) => number = (index) => index): Row[] {
  return Array.from({ length }, (_, index) => ({
    id: id(index),
    chat: CHAT,
    role: index % 2 === 0 ? 'user' : 'assistant',
    parts: [{ type: 'text', text: `Message ${index}` }],
    status: 'active',
    createdAt: new Date(Date.UTC(2026, 0, 1, 0, minutes(index))).toISOString(),
  }));
}

function compact(rows: Row[], index: number, data: Compaction): Row[] {
  const { summary = `Summary at ${index}`, status = 'completed', keepFrom } = data;
  const part = {
    type: 'data-compaction' as const,
    id: `compaction-${index}`,
    data: { status, reason: 'auto', summary, ...(keepFrom ? { keepFrom } : {}) },
  };

  return rows.with(index, { ...rows[index], parts: [...rows[index].parts, part] });
}

function matches(row: Row, where: Where): boolean {
  return Object.entries(where).every(([key, value]) => {
    if (key === 'and') return (value as Where[]).every((entry) => matches(row, entry));

    const field = row[key as keyof Row] as string;

    return Object.entries(value as Record<string, unknown>).every(([operator, expected]) => {
      if (operator === 'equals') return field === expected;
      if (operator === 'not_equals') return field !== expected;
      if (operator === 'less_than_equal') return field <= (expected as string);
      if (operator === 'not_in') return !(expected as string[]).includes(field);

      throw new Error(`The test database has no operator '${operator}'.`);
    });
  });
}

function database(rows: Row[]) {
  const reads: number[] = [];

  const find = ({ where, sort, limit = 0 }: { where: Where; sort: string[]; limit?: number }) => {
    const direction = sort[0].startsWith('-') ? -1 : 1;
    const key = ({ createdAt, id }: Row) => `${createdAt} ${id}`;
    const found = rows
      .filter((row) => matches(row, where))
      .sort((a, b) => direction * (key(a) < key(b) ? -1 : 1));

    const docs = limit > 0 ? found.slice(0, limit) : found;

    reads.push(docs.length);

    return Promise.resolve({ docs });
  };

  const count = ({ where }: { where: Where }) =>
    Promise.resolve({ totalDocs: rows.filter((row) => matches(row, where)).length });

  const req = {
    frogbot: { config: { chat: { enabled: true, messagesSlug: 'messages' } }, find, count },
  } as unknown as FrogBotRequest;

  return { req, reads };
}

function wholeHistory(rows: Row[]): UIMessage[] {
  return rows
    .filter((row) => row.chat === CHAT && row.status !== 'queued')
    .map(({ id, role, parts }) => ({ id, role, parts }));
}

const pendingApproval: UIMessage['parts'][number] = {
  type: 'dynamic-tool',
  toolName: 'close_ticket',
  toolCallId: 'call-1',
  state: 'approval-requested',
  input: { ticket: 'T-1' },
  approval: { id: 'approval-1' },
};

const compacted = compact(chat(2_000), 1_989, { keepFrom: id(1_980) });

const manual = compacted.with(1_989, {
  ...compacted[1_989],
  parts: compacted[1_989].parts.slice(-1),
});

describe('loadChatHistory', () => {
  it.each<[string, Row[]]>([
    ['a chat with one message', chat(1)],
    ['a chat of exactly one page', chat(50)],
    ['a long chat never compacted', chat(420)],
    ['a compacted chat', compacted],
    ['a manual compaction in its own message', manual],
    [
      'a pending approval after a compaction',
      [...compacted.slice(0, -1), { ...compacted[1_999], parts: [pendingApproval] }],
    ],
    ['several compactions', compact(compacted, 1_201, { keepFrom: id(1_190) })],
    ['a compaction that kept more than a page', compact(chat(900), 899, { keepFrom: id(310) })],
    ['a compaction far from the end', compact(chat(900), 301, { keepFrom: id(290) })],
    ['a failed compaction after a completed one', compact(compacted, 1_995, { status: 'failed' })],
    ['a compaction cut off while running', compact(compacted, 1_995, { status: 'running' })],
    ['only a failed compaction', compact(chat(300), 295, { status: 'failed' })],
    ['a completed compaction with no summary', compact(chat(300), 295, { summary: '' })],
    ['a compaction with no kept message', compact(chat(300), 295, {})],
    [
      'a branch, whose compaction names a message of its source',
      compact(chat(300), 295, { keepFrom: 'source' }),
    ],
    ['a deleted kept message', compacted.toSpliced(1_980, 1)],
    [
      'messages sharing one time',
      compact(
        chat(400, (index) => Math.floor(index / 130)),
        301,
        { keepFrom: id(255) },
      ),
    ],
    ['queued messages', compacted.with(1_999, { ...compacted[1_999], status: 'queued' })],
    [
      'messages of other chats',
      compacted.flatMap((row) => [row, { ...row, id: `${row.id}-other`, chat: 2 }]),
    ],
  ])('gives the model what the whole history gives it: %s', async (_name, rows) => {
    const whole = wholeHistory(rows);
    const { req } = database(rows);
    const history = await loadChatHistory({ req, chatId: CHAT, tools: {} });
    const { messages } = compactedHistory(whole);

    expect(compactedHistory(history)).toEqual(compactedHistory(whole));
    expect(history.at(-1)).toEqual(whole.at(-1));
    expect(messages.filter(({ id }) => beforeLatestCompaction(history).has(id))).toEqual(
      messages.filter(({ id }) => beforeLatestCompaction(whole).has(id)),
    );
  });

  it.each([
    ['a compacted chat', compacted],
    ['a branch of a compacted chat', compact(chat(2_000), 1_989, { keepFrom: 'source' })],
  ])('reads one page of %s, however long it is', async (_name, rows) => {
    const { req, reads } = database(rows);

    await loadChatHistory({ req, chatId: CHAT, tools: {} });

    expect(reads).toEqual([50]);
  });

  it('reads each message of a chat never compacted once, in few queries', async () => {
    const { req, reads } = database(chat(1_000));

    const history = await loadChatHistory({ req, chatId: CHAT, tools: {} });

    expect(history).toHaveLength(1_000);
    expect(reads).toEqual([50, 150, 600, 200]);
  });
});
