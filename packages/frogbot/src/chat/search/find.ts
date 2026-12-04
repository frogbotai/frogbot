import type { Where } from 'payload';

import type { SearchResult } from '../../search/types.js';
import type { ToolCtx } from '../../tools/types.js';
import { relationID } from '../../utilities/relationID.js';
import { BRANCH_ID_PREFIX } from '../branchChat.js';
import { CHAT_SEARCH_INDEX } from './indexes.js';
import { type ChatRow, type ID, type MessageRow, SENT, slugs } from './shared.js';

const CANDIDATES = 100;
const ID_PAGE = 500;
const SNIPPET = 200;

export type Hit = {
  chat: ChatRow;
  message?: MessageRow;
  score: number;
  snippet: string;
  date?: string;
};

type Scope = { ctx: ToolCtx; user: ID; from?: string; to?: string; limit: number };

const termPattern = /[\p{L}\p{M}\p{N}]+/gu;

function snippet(text: string, query: string): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  const lower = flat.toLowerCase();
  const at = (query.toLowerCase().match(termPattern) ?? [])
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

function notCurrent(ctx: ToolCtx): Where[] {
  return ctx.agent.chatId === undefined ? [] : [{ id: { not_equals: ctx.agent.chatId } }];
}

async function* ownChatPages({ ctx, user }: Scope): AsyncGenerator<Map<string, ChatRow>> {
  const { chats } = slugs(ctx);
  let after: ID | undefined;

  for (;;) {
    const { docs } = await ctx.req.frogbot.find({
      collection: chats,
      where: {
        and: [
          { user: { equals: user } },
          ...notCurrent(ctx),
          ...(after === undefined ? [] : [{ id: { greater_than: after } }]),
        ],
      },
      select: { title: true, createdAt: true },
      sort: 'id',
      limit: ID_PAGE,
      pagination: false,
      depth: 0,
      req: ctx.req,
      overrideAccess: ctx.overrideAccess,
    });

    const page = docs as ChatRow[];

    if (page.length) yield new Map(page.map((chat) => [String(chat.id), chat]));

    if (page.length < ID_PAGE) return;

    after = page[page.length - 1].id;
  }
}

function dateRange(from?: string, to?: string): Where[] {
  return [
    ...(from ? [{ createdAt: { greater_than_equal: from } }] : []),
    ...(to ? [{ createdAt: { less_than_equal: to } }] : []),
  ];
}

async function searchMessages({
  ctx,
  ids,
  limit,
  query,
  range,
}: {
  ctx: ToolCtx;
  ids: ID[];
  range: Where[];
  query: string;
  limit: number;
}): Promise<{ doc: MessageRow; score: number }[]> {
  const { messages } = slugs(ctx);
  const best = new Map<string, { doc: MessageRow; score: number }>();
  let remaining = ids;

  while (remaining.length > 0) {
    const result = await ctx.req.frogbot.search({
      collection: messages,
      index: CHAT_SEARCH_INDEX,
      query: { text: query },
      where: { and: [{ chat: { in: remaining } }, SENT, ...range] },
      select: { chat: true, text: true, createdAt: true },
      limit: CANDIDATES,
      depth: 0,
      req: ctx.req,
      overrideAccess: true,
    });

    for (const { doc, score } of scored(result)) {
      const message = doc as MessageRow;
      const chat = String(relationID(message.chat));

      if (!best.has(chat)) best.set(chat, { doc: message, score });
    }

    if (result.hits.length < CANDIDATES || best.size >= limit) break;

    remaining = remaining.filter((id) => !best.has(String(id)));
  }

  return [...best.values()];
}

async function readableMessages(ctx: ToolCtx, ids: ID[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();

  const { docs } = await ctx.req.frogbot.find({
    collection: slugs(ctx).messages,
    where: { id: { in: ids } },
    select: { id: true },
    pagination: false,
    depth: 0,
    req: ctx.req,
    overrideAccess: ctx.overrideAccess,
  });

  return new Set(docs.map(({ id }) => String(id)));
}

async function searchPage(
  scope: Scope & { query: string },
  own: Map<string, ChatRow>,
): Promise<Hit[]> {
  const { ctx, from, limit, query, to } = scope;
  const ids = [...own.values()].map(({ id }) => id);
  const range = dateRange(from, to);

  const [messageHits, titleResult] = await Promise.all([
    searchMessages({ ctx, ids, range, query, limit }),
    ctx.req.frogbot.search({
      collection: slugs(ctx).chats,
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
    messageHits.map(({ doc }) => doc.id),
  );

  const best = new Map<string, Hit>();

  const keep = (hit: Hit) => {
    const key = String(hit.chat.id);
    const previous = best.get(key);

    if (!previous || hit.score > previous.score) best.set(key, hit);
  };

  for (const { doc, score } of messageHits) {
    const chat = own.get(String(relationID(doc.chat)));

    if (chat && readable.has(String(doc.id))) {
      keep({ chat, message: doc, score, snippet: snippet(doc.text ?? '', query) });
    }
  }

  for (const { doc, score } of scored(titleResult)) {
    const chat = own.get(String(doc.id));

    if (chat) keep({ chat, score, snippet: `Title: ${chat.title ?? ''}` });
  }

  return [...best.values()];
}

function isBranchCopy(message?: MessageRow): boolean {
  return String(message?.id ?? '').startsWith(BRANCH_ID_PREFIX);
}

function collapseCopies(hits: Hit[]): Hit[] {
  const originals = new Set(
    hits.flatMap(({ message }) => (message?.text && !isBranchCopy(message) ? [message.text] : [])),
  );

  const seen = new Set<string>();

  return hits
    .sort(
      (a, b) =>
        b.score - a.score || (a.message?.createdAt ?? '').localeCompare(b.message?.createdAt ?? ''),
    )
    .filter(({ message }) => {
      const text = message?.text;

      if (!text || !isBranchCopy(message)) return true;
      if (originals.has(text) || seen.has(text)) return false;

      seen.add(text);

      return true;
    });
}

async function searchAll(scope: Scope & { query: string }): Promise<Hit[]> {
  const hits: Hit[] = [];

  for await (const own of ownChatPages(scope)) hits.push(...(await searchPage(scope, own)));

  return collapseCopies(hits).slice(0, scope.limit);
}

function anyWord(query: string): string | undefined {
  if (/"|(^|\s)-/.test(query)) return undefined;

  const words = query
    .split(/\s+/)
    .filter((word) => /[\p{L}\p{M}\p{N}]/u.test(word) && word.toLowerCase() !== 'or');

  return words.length > 1 ? words.join(' or ') : undefined;
}

async function edgeMessage(
  ctx: ToolCtx,
  chat: ID,
  edge: 'first' | 'last',
): Promise<MessageRow | undefined> {
  const { docs } = await ctx.req.frogbot.find({
    collection: slugs(ctx).messages,
    where: { and: [{ chat: { equals: chat } }, SENT] },
    select: { chat: true, text: true, createdAt: true },
    sort: edge === 'first' ? ['createdAt', 'id'] : ['-createdAt', '-id'],
    limit: 1,
    depth: 0,
    req: ctx.req,
    overrideAccess: ctx.overrideAccess,
  });

  return docs[0] as MessageRow | undefined;
}

/** The person's chats that best match `query`, one hit per chat. */
export async function searchHits(scope: Scope & { query: string }): Promise<Hit[]> {
  let hits = await searchAll(scope);
  const relaxed = hits.length ? undefined : anyWord(scope.query);

  if (relaxed) hits = await searchAll({ ...scope, query: relaxed });

  return Promise.all(
    hits.map(async (hit) => {
      if (hit.message) return hit;

      const first = await edgeMessage(scope.ctx, hit.chat.id, 'first');

      return first ? { ...hit, message: first } : hit;
    }),
  );
}

/** The person's chats with the newest last message, each with that message. */
export async function recentChats({ ctx, from, limit, to, user }: Scope): Promise<Hit[]> {
  const { docs } = await ctx.req.frogbot.find({
    collection: slugs(ctx).chats,
    where: {
      and: [
        { user: { equals: user } },
        { lastMessageAt: { exists: true } },
        ...notCurrent(ctx),
        ...(from ? [{ lastMessageAt: { greater_than_equal: from } }] : []),
        ...(to ? [{ lastMessageAt: { less_than_equal: to } }] : []),
      ],
    },
    select: { title: true, createdAt: true, lastMessageAt: true },
    sort: '-lastMessageAt',
    limit,
    depth: 0,
    req: ctx.req,
    overrideAccess: ctx.overrideAccess,
  });

  return Promise.all(
    (docs as ChatRow[]).map(async (chat) => {
      const last = await edgeMessage(ctx, chat.id, 'last');

      return {
        chat,
        score: 0,
        date: chat.lastMessageAt ?? undefined,
        ...(last
          ? { message: last, snippet: snippet(last.text ?? '', '') }
          : { snippet: '(no messages)' }),
      };
    }),
  );
}
