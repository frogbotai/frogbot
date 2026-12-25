import type { Where } from 'payload';

import type { ToolCtx } from '../../tools/types.js';
import { SENT_MESSAGES } from '../collections/messages.js';
import { messageTextParts } from '../messageText.js';
import { clip, DATA_NOTE, type MessageRow, slugs } from './shared.js';

export const MAX_WINDOW = 40;

const MAX_PART = 2000;
const MAX_MESSAGE = 4000;
const MAX_READ = 40_000;
const CUT = '(window cut to fit: read again with a smaller before or after)';

function messageLine(message: MessageRow): string {
  const text = clip(
    messageTextParts({ role: message.role, parts: message.parts })
      .map((part) => clip(part, MAX_PART))
      .join('\n'),
    MAX_MESSAGE,
  );

  const body = (text || '(no text)').replace(/^/gm, '> ');

  return `[${String(message.id)}] ${message.role ?? 'unknown'} · ${message.createdAt}\n${body}`;
}

function fit(anchor: string, older: string[], newer: string[]): string {
  let budget = MAX_READ - DATA_NOTE.length - CUT.length - anchor.length - 4;
  const sides = [
    { lines: older, kept: [] as string[], open: true },
    { lines: newer, kept: [] as string[], open: true },
  ];

  for (let index = 0; sides.some(({ open }) => open); index++) {
    for (const side of sides) {
      const line = side.lines[index];

      if (!side.open || line === undefined || budget < line.length + 2) {
        side.open = false;
        continue;
      }

      budget -= line.length + 2;
      side.kept.push(line);
    }
  }

  const [before, after] = sides.map(({ kept }) => kept);
  const cut = before.length < older.length || after.length < newer.length;

  return [DATA_NOTE, ...before.reverse(), anchor, ...after, ...(cut ? [CUT] : [])].join('\n\n');
}

export async function readWindow({
  after,
  around,
  before,
  chat,
  ctx,
  own,
}: {
  ctx: ToolCtx;
  own: Where[];
  chat: string;
  around: string;
  before: number;
  after: number;
}): Promise<string> {
  const { chats, messages } = slugs(ctx);
  const access = { depth: 0, req: ctx.req, overrideAccess: ctx.overrideAccess } as const;

  const owned = await ctx.req.frogbot.find({
    collection: chats,
    where: { and: [{ id: { equals: chat } }, ...own] },
    select: { id: true },
    limit: 1,
    ...access,
  });

  const anchor = owned.docs.length
    ? ((
        await ctx.req.frogbot.find({
          collection: messages,
          where: { and: [{ id: { equals: around } }, { chat: { equals: chat } }, SENT_MESSAGES] },
          limit: 1,
          ...access,
        })
      ).docs[0] as MessageRow | undefined)
    : undefined;

  if (!anchor) return `No message ${around} in chat ${chat} that you can read.`;

  const others = [{ chat: { equals: chat } }, { id: { not_equals: anchor.id } }, SENT_MESSAGES];

  const [previous, next] = await Promise.all([
    before
      ? ctx.req.frogbot.find({
          collection: messages,
          where: { and: [...others, { createdAt: { less_than_equal: anchor.createdAt } }] },
          sort: ['-createdAt', '-id'],
          limit: before,
          ...access,
        })
      : { docs: [] },
    after
      ? ctx.req.frogbot.find({
          collection: messages,
          where: { and: [...others, { createdAt: { greater_than: anchor.createdAt } }] },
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

  return fit(
    messageLine(anchor),
    (previous.docs.slice(0, older) as MessageRow[]).map(messageLine),
    (next.docs.slice(0, newer) as MessageRow[]).map(messageLine),
  );
}
