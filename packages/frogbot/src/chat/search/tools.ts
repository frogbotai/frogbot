import type { Where } from 'payload';
import { z } from 'zod';

import type { SearchResult } from '../../search/types.js';
import type { AnyTool, ToolCtx } from '../../tools/types.js';
import type { CollectionSlug } from '../../types/generated.js';
import { relationID } from '../../utilities/relationID.js';
import { messageText } from '../messageText.js';
import { CHAT_SEARCH_INDEX } from './indexes.js';

export const CHAT_SEARCH_TOOL_SLUGS = ['chat_search', 'chat_read'] as const;

const SEARCH_LIMIT = 10;
const MAX_SEARCH_LIMIT = 25;
const CANDIDATES = 100;
const ROUNDS = 5;
const SNIPPET = 200;
const WINDOW_SIDE = 10;
const MAX_WINDOW = 40;
const MAX_PART = 2000;

const NO_PERSON = 'Chat search needs a signed-in person: this run has none.';

type ID = number | string;

type ChatRow = { id: ID; title?: string | null; createdAt: string };

type MessageRow = {
  id: ID;
  chat: unknown;
  role?: string;
  parts?: unknown;
  text?: string | null;
  createdAt: string;
};

type Hit = { chat: ChatRow; message?: MessageRow; score: number; snippet: string };

function slugs(ctx: ToolCtx): { chats: CollectionSlug; messages: CollectionSlug } {
  const chat = ctx.req.frogbot.config.chat;

  if (!chat.enabled) throw new Error('[frogbot] Chat search needs chat persistence.');

  return { chats: chat.chatsSlug, messages: chat.messagesSlug };
}

function day(value: string): string {
  return value.slice(0, 10);
}

function snippet(text: string, query: string): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  const lower = flat.toLowerCase();
  const at = query
    .toLowerCase()
    .split(/\W+/)
    .filter(Boolean)
    .map((word) => lower.indexOf(word))
    .find((index) => index >= 0);

  const start = Math.max(0, (at ?? 0) - SNIPPET / 4);
  const cut = flat.slice(start, start + SNIPPET);

  return `${start > 0 ? '…' : ''}${cut}${start + SNIPPET < flat.length ? '…' : ''}`;
}

function scored(result: SearchResult): { doc: Record<string, unknown>; score: number }[] {
  const sign = result.ranking.higherIsBetter ? 1 : -1;

  return result.hits.map(({ doc, score }) => ({
    doc: doc as Record<string, unknown>,
    score: sign * score,
  }));
}

async function ownChats(
  ctx: ToolCtx,
  chats: CollectionSlug,
  user: ID,
): Promise<Map<string, ChatRow>> {
  const current = ctx.agent.chatId;

  const { docs } = await ctx.req.frogbot.find({
    collection: chats,
    where: {
      and: [
        { user: { equals: user } },
        ...(current === undefined ? [] : [{ id: { not_equals: current } }]),
      ],
    },
    select: { title: true, createdAt: true },
    pagination: false,
    depth: 0,
    req: ctx.req,
    overrideAccess: ctx.overrideAccess,
  });

  return new Map((docs as ChatRow[]).map((chat) => [String(chat.id), chat]));
}

function dateRange(from?: string, to?: string): Where[] {
  return [
    ...(from ? [{ createdAt: { greater_than_equal: from } }] : []),
    ...(to ? [{ createdAt: { less_than_equal: to } }] : []),
  ];
}

async function searchHits({
  ctx,
  from,
  limit,
  query,
  to,
  user,
}: {
  ctx: ToolCtx;
  user: ID;
  query: string;
  from?: string;
  to?: string;
  limit: number;
}): Promise<Hit[]> {
  const { chats, messages } = slugs(ctx);
  const own = await ownChats(ctx, chats, user);

  if (own.size === 0) return [];

  const ids = [...own.values()].map(({ id }) => id);
  const range = dateRange(from, to);

  const [messageHits, titleResult] = await Promise.all([
    searchMessages({ ctx, messages, ids, range, query, limit }),
    ctx.req.frogbot.search({
      collection: chats,
      index: CHAT_SEARCH_INDEX,
      query: { text: query },
      where: { and: [{ id: { in: ids } }, ...range] },
      select: { title: true, createdAt: true },
      limit,
      depth: 0,
      req: ctx.req,
      overrideAccess: true,
    }),
  ]);

  const readable = await readableMessages(
    ctx,
    messages,
    messageHits.map(({ doc }) => doc.id),
  );

  const best = new Map<string, Hit>();

  const keep = (hit: Hit) => {
    const key = String(hit.chat.id);
    const previous = best.get(key);

    if (!previous || hit.score > previous.score) best.set(key, hit);
  };

  for (const { doc, score } of messageHits) {
    const message = doc;
    const chat = own.get(String(relationID(message.chat)));

    if (!chat || !readable.has(String(message.id))) continue;

    keep({ chat, message, score, snippet: snippet(message.text ?? '', query) });
  }

  for (const { doc, score } of scored(titleResult)) {
    const chat = own.get(String(doc.id));

    if (chat) keep({ chat, score, snippet: `Title: ${chat.title ?? ''}` });
  }

  const hits = [...best.values()].sort((a, b) => b.score - a.score).slice(0, limit);

  return withFirstMessages(ctx, messages, hits);
}

async function searchMessages({
  ctx,
  ids,
  limit,
  messages,
  query,
  range,
}: {
  ctx: ToolCtx;
  messages: CollectionSlug;
  ids: ID[];
  range: Where[];
  query: string;
  limit: number;
}): Promise<{ doc: MessageRow; score: number }[]> {
  const hits: { doc: MessageRow; score: number }[] = [];
  const found = new Set<string>();
  let remaining = ids;

  for (let round = 0; round < ROUNDS && remaining.length > 0; round++) {
    const result = await ctx.req.frogbot.search({
      collection: messages,
      index: CHAT_SEARCH_INDEX,
      query: { text: query },
      where: { and: [{ chat: { in: remaining } }, ...range] },
      select: { chat: true, text: true, createdAt: true },
      limit: CANDIDATES,
      depth: 0,
      req: ctx.req,
      overrideAccess: true,
    });

    for (const { doc, score } of scored(result)) {
      const message = doc as MessageRow;

      hits.push({ doc: message, score });
      found.add(String(relationID(message.chat)));
    }

    if (result.hits.length < CANDIDATES || found.size >= limit) break;

    remaining = remaining.filter((id) => !found.has(String(id)));
  }

  return hits;
}

async function readableMessages(
  ctx: ToolCtx,
  messages: CollectionSlug,
  ids: ID[],
): Promise<Set<string>> {
  if (ids.length === 0) return new Set();

  const { docs } = await ctx.req.frogbot.find({
    collection: messages,
    where: { id: { in: ids } },
    select: { id: true },
    pagination: false,
    depth: 0,
    req: ctx.req,
    overrideAccess: ctx.overrideAccess,
  });

  return new Set(docs.map(({ id }) => String(id)));
}

async function withFirstMessages(
  ctx: ToolCtx,
  messages: CollectionSlug,
  hits: Hit[],
): Promise<Hit[]> {
  return Promise.all(
    hits.map(async (hit) => {
      if (hit.message) return hit;

      const { docs } = await ctx.req.frogbot.find({
        collection: messages,
        where: { chat: { equals: hit.chat.id } },
        select: { chat: true, createdAt: true },
        sort: ['createdAt', 'id'],
        limit: 1,
        depth: 0,
        req: ctx.req,
        overrideAccess: ctx.overrideAccess,
      });

      const first = docs[0] as MessageRow | undefined;

      return first ? { ...hit, message: first } : hit;
    }),
  );
}

function hitLine({ chat, message, snippet: text }: Hit): string {
  const title = chat.title?.trim() || 'Untitled';
  const at = message ? ` · message ${String(message.id)}` : '';

  return `- chat ${String(chat.id)} · "${title}" · ${day(message?.createdAt ?? chat.createdAt)}${at}\n  ${text}`;
}

function messageLine(message: MessageRow): string {
  const text = messageText({ role: message.role, parts: message.parts })
    .split('\n')
    .map((part) => (part.length > MAX_PART ? `${part.slice(0, MAX_PART)}…` : part))
    .join('\n');

  return `[${String(message.id)}] ${message.role ?? 'unknown'} · ${message.createdAt}\n${text || '(no text)'}`;
}

async function readWindow({
  after,
  around,
  before,
  chat,
  ctx,
  user,
}: {
  ctx: ToolCtx;
  user: ID;
  chat: string;
  around: string;
  before: number;
  after: number;
}): Promise<string> {
  const { chats, messages } = slugs(ctx);
  const access = { depth: 0, req: ctx.req, overrideAccess: ctx.overrideAccess } as const;

  const owned = await ctx.req.frogbot.find({
    collection: chats,
    where: { and: [{ id: { equals: chat } }, { user: { equals: user } }] },
    select: { id: true },
    limit: 1,
    ...access,
  });

  const anchor = owned.docs.length
    ? ((
        await ctx.req.frogbot.find({
          collection: messages,
          where: { and: [{ id: { equals: around } }, { chat: { equals: chat } }] },
          limit: 1,
          ...access,
        })
      ).docs[0] as MessageRow | undefined)
    : undefined;

  if (!anchor) return `No message ${around} in chat ${chat} that you can read.`;

  const others = { chat: { equals: chat }, id: { not_equals: anchor.id } };

  const [previous, next] = await Promise.all([
    before
      ? ctx.req.frogbot.find({
          collection: messages,
          where: { ...others, createdAt: { less_than_equal: anchor.createdAt } },
          sort: ['-createdAt', '-id'],
          limit: before,
          ...access,
        })
      : { docs: [] },
    after
      ? ctx.req.frogbot.find({
          collection: messages,
          where: { ...others, createdAt: { greater_than: anchor.createdAt } },
          sort: ['createdAt', 'id'],
          limit: after,
          ...access,
        })
      : { docs: [] },
  ]);

  let older = previous.docs.length;
  let newer = next.docs.length;

  while (older + newer + 1 > MAX_WINDOW) {
    if (older >= newer) older--;
    else newer--;
  }

  const window = [
    ...(previous.docs.slice(0, older) as MessageRow[]).reverse(),
    anchor,
    ...(next.docs.slice(0, newer) as MessageRow[]),
  ];

  return window.map(messageLine).join('\n\n');
}

const dateInput = z.string().datetime({ offset: true }).or(z.string().date()).optional();

/**
 * The tools an agent with `chatSearch: true` gets: search the person's own earlier chats by
 * words, then read a window of messages around a hit. Both run with the run's access and never
 * return another person's chat or the chat the agent runs in.
 */
export const chatSearchTools: readonly AnyTool[] = [
  {
    slug: 'chat_search',
    label: 'Chats: Search',
    description:
      "Search the person's earlier chats by words in their messages or titles. Each hit shows the chat id, title, date, message id and a snippet. Open one with `chat_read`.",
    inputSchema: z.object({
      query: z.string().trim().min(1).describe('Words to look for'),
      from: dateInput.describe('Only messages on or after this date, such as `2026-11-01`'),
      to: dateInput.describe('Only messages on or before this date'),
      limit: z.number().int().min(1).max(MAX_SEARCH_LIMIT).optional().describe('Default 10'),
    }),
    execute: async ({ from, limit, query, to }, ctx) => {
      const user = ctx.req.user?.id;

      if (user === undefined) return NO_PERSON;

      const hits = await searchHits({ ctx, user, query, from, to, limit: limit ?? SEARCH_LIMIT });

      return hits.length === 0 ? 'No matching chats.' : hits.map(hitLine).join('\n');
    },
  },
  {
    slug: 'chat_read',
    label: 'Chats: Read',
    description:
      'Read the messages around one message of an earlier chat, oldest first, from the ids `chat_search` showed.',
    inputSchema: z.object({
      chat: z.union([z.string(), z.number()]).describe('The chat id'),
      around: z.string().describe('The message id'),
      before: z
        .number()
        .int()
        .min(0)
        .max(MAX_WINDOW - 1)
        .optional()
        .describe('Older messages to include. Default 10'),
      after: z
        .number()
        .int()
        .min(0)
        .max(MAX_WINDOW - 1)
        .optional()
        .describe('Newer messages to include. Default 10'),
    }),
    execute: ({ after, around, before, chat }, ctx) => {
      const user = ctx.req.user?.id;

      if (user === undefined) return NO_PERSON;

      return readWindow({
        ctx,
        user,
        chat: String(chat),
        around,
        before: before ?? WINDOW_SIDE,
        after: after ?? WINDOW_SIDE,
      });
    },
  },
];
