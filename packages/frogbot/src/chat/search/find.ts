import type { UIMessage } from 'ai';
import type { Where } from 'payload';

import type { SearchResult } from '../../search/types.js';
import type { ToolCtx } from '../../tools/types.js';
import { relationID } from '../../utilities/relationID.js';
import { BRANCH_ID_PREFIX } from '../branchChat.js';
import { SENT_MESSAGES } from '../collections/messages.js';
import { latestCompaction } from '../compaction/history.js';
import { CHAT_SEARCH_INDEX } from './indexes.js';
import { type ChatRow, flatten, type ID, type MessageRow, sliceWhole, slugs } from './shared.js';

const CANDIDATES = 100;
const ID_PAGE = 500;
const SNIPPET = 200;
const COMPACTION_PAGE = 50;
const RECENT_PAGES = 20;

export type Hit = {
  chat: ChatRow;
  message?: MessageRow;
  score: number;
  snippet: string;
  date?: string;
  /** The hit is in the summarized part of the chat the agent runs in. */
  current?: boolean;
};

type Scope = { ctx: ToolCtx; own: Where[]; from?: string; to?: string; limit: number };

const termPattern = /[\p{L}\p{M}\p{N}]+/gu;

function anchor(flat: string, query: string): number | undefined {
  const terms = [...new Set(query.toLowerCase().match(termPattern) ?? [])]
    .filter((term) => term !== 'or')
    .sort((a, b) => b.length - a.length);

  for (const term of terms) {
    const match = new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])${term}`, 'iu').exec(flat);

    if (match) return match.index;
  }

  return undefined;
}

function snippet(text: string, query: string): string {
  const flat = flatten(text);
  const start = Math.max(0, (anchor(flat, query) ?? 0) - SNIPPET / 4);
  const end = start + SNIPPET;

  return `${start > 0 ? '…' : ''}${sliceWhole(flat, start, end)}${end < flat.length ? '…' : ''}`;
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

const CHAT_SELECT = { title: true, createdAt: true, agent: true } as const;

function activeSince(from?: string): Where[] {
  return from
    ? [
        {
          or: [
            { lastMessageAt: { greater_than_equal: from } },
            { lastMessageAt: { exists: false } },
          ],
        },
      ]
    : [];
}

async function* ownChatPages({ ctx, from, own }: Scope): AsyncGenerator<Map<string, ChatRow>> {
  const { chats } = slugs(ctx);
  let after: ID | undefined;

  for (;;) {
    const { docs } = await ctx.req.frogbot.find({
      collection: chats,
      where: {
        and: [
          ...own,
          ...notCurrent(ctx),
          ...activeSince(from),
          ...(after === undefined ? [] : [{ id: { greater_than: after } }]),
        ],
      },
      select: CHAT_SELECT,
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
      where: { and: [{ chat: { in: remaining } }, SENT_MESSAGES, ...range] },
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
  hiddenBefore?: string,
): Promise<Hit[]> {
  const { ctx, from, limit, query, to } = scope;
  const ids = [...own.values()].map(({ id }) => id);
  const range = dateRange(from, to);
  const hidden = hiddenBefore ? [{ createdAt: { less_than: hiddenBefore } }] : [];

  const [messageHits, titleResult] = await Promise.all([
    searchMessages({ ctx, ids, range: [...range, ...hidden], query, limit }),
    hiddenBefore
      ? undefined
      : ctx.req.frogbot.search({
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
      keep({
        chat,
        message: doc,
        score,
        snippet: snippet(doc.text ?? '', query),
        ...(hiddenBefore ? { current: true } : {}),
      });
    }
  }

  for (const { doc, score } of titleResult ? scored(titleResult) : []) {
    const chat = own.get(String(doc.id));

    if (chat) keep({ chat, score, snippet: `Title: ${flatten(chat.title ?? '')}` });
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

async function compactedBefore(ctx: ToolCtx, chat: ID): Promise<string | undefined> {
  const { messages } = slugs(ctx);
  const access = { depth: 0, req: ctx.req, overrideAccess: ctx.overrideAccess } as const;

  for (let page = 1; ; page++) {
    const { docs, hasNextPage } = await ctx.req.frogbot.find({
      collection: messages,
      where: { and: [{ chat: { equals: chat } }, { role: { equals: 'assistant' } }] },
      select: { role: true, parts: true, createdAt: true },
      sort: ['-createdAt', '-id'],
      limit: COMPACTION_PAGE,
      page,
      ...access,
    });

    const oldestFirst = [...(docs as MessageRow[])].reverse();
    const latest = latestCompaction(
      oldestFirst.map(({ id, parts }) => ({
        id: String(id),
        role: 'assistant',
        parts: Array.isArray(parts) ? parts : [],
      })) as UIMessage[],
    );

    if (latest) {
      const compacted = oldestFirst[latest.index].createdAt;
      const kept = latest.part.data.keepFrom
        ? ((
            await ctx.req.frogbot.find({
              collection: messages,
              where: {
                and: [{ id: { equals: latest.part.data.keepFrom } }, { chat: { equals: chat } }],
              },
              select: { createdAt: true },
              limit: 1,
              ...access,
            })
          ).docs[0] as MessageRow | undefined)
        : undefined;

      return kept && kept.createdAt <= compacted ? kept.createdAt : compacted;
    }

    if (!hasNextPage) return undefined;
  }
}

async function currentChatHits(scope: Scope & { query: string }): Promise<Hit[]> {
  const { ctx, own } = scope;
  const chatId = ctx.agent.chatId;

  if (chatId === undefined) return [];

  const { docs } = await ctx.req.frogbot.find({
    collection: slugs(ctx).chats,
    where: { and: [...own, { id: { equals: chatId } }] },
    select: CHAT_SELECT,
    limit: 1,
    depth: 0,
    req: ctx.req,
    overrideAccess: ctx.overrideAccess,
  });

  const chat = docs[0] as ChatRow | undefined;
  const before = chat ? await compactedBefore(ctx, chat.id) : undefined;

  return chat && before ? searchPage(scope, new Map([[String(chat.id), chat]]), before) : [];
}

async function searchAll(scope: Scope & { query: string }): Promise<Hit[]> {
  const hits: Hit[] = await currentChatHits(scope);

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
  range: Where[] = [],
): Promise<MessageRow | undefined> {
  const { docs } = await ctx.req.frogbot.find({
    collection: slugs(ctx).messages,
    where: { and: [{ chat: { equals: chat } }, SENT_MESSAGES, ...range] },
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

/**
 * The person's chats that spoke last, newest first, each with its last message in the range. A
 * chat that went on after `to` can still have spoken in the range, so chats are read a page at a
 * time, newest first, until `limit` of them spoke in the range.
 */
export async function recentChats({ ctx, from, limit, own, to }: Scope): Promise<Hit[]> {
  const range = dateRange(from, to);
  const hits: Hit[] = [];

  for (let page = 1; page <= RECENT_PAGES && hits.length < limit; page++) {
    const { docs, hasNextPage } = await ctx.req.frogbot.find({
      collection: slugs(ctx).chats,
      where: {
        and: [
          ...own,
          { lastMessageAt: { exists: true } },
          ...notCurrent(ctx),
          ...(from ? [{ lastMessageAt: { greater_than_equal: from } }] : []),
        ],
      },
      select: { ...CHAT_SELECT, lastMessageAt: true },
      sort: ['-lastMessageAt', '-id'],
      limit: to ? limit * 3 : limit,
      page,
      depth: 0,
      req: ctx.req,
      overrideAccess: ctx.overrideAccess,
    });

    const found = await Promise.all(
      (docs as ChatRow[]).map(async (chat): Promise<Hit | undefined> => {
        const last = await edgeMessage(ctx, chat.id, 'last', range);

        if (!last) {
          return range.length
            ? undefined
            : { chat, score: 0, date: chat.lastMessageAt ?? undefined, snippet: '(no messages)' };
        }

        return {
          chat,
          score: 0,
          date: range.length ? last.createdAt : (chat.lastMessageAt ?? undefined),
          message: last,
          snippet: snippet(last.text ?? '', ''),
        };
      }),
    );

    hits.push(...found.filter((hit) => hit !== undefined));

    if (!hasNextPage) break;
  }

  return hits.sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '')).slice(0, limit);
}
