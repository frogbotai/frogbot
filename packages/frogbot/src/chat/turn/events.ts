import type { UIMessageChunk } from 'ai';

import type { DocID } from '../../collections/config/types.js';
import type { FrogBot } from '../../frogbot.js';
import type { FrogBotRequest } from '../../types/request.js';
import { CHAT_TURN_EVENTS_SLUG } from '../collections/turnEvents.js';
import { CHAT_TURNS_SLUG } from '../collections/turns.js';
import type { TurnClaim } from './types.js';

/** How the reply log batches, follows and expires. Mutable so tests can shorten it. */
export const TURN_EVENT_TIMING = {
  /** The longest a chunk waits before its batch is written. */
  flushMs: 250,
  /** How often a reader looks for new batches while the turn runs. */
  followMs: 250,
  /** How long a log outlives its turn going idle. */
  graceMs: 30_000,
  /** How long a reader waits for a running turn's first batch before giving up. */
  openWaitMs: 2_000,
};

const FLUSH_BYTES = 16 * 1024;
const SETTLE_ATTEMPTS = 5;
const WRITE_ATTEMPTS = 4;
const WRITE_RETRY_MS = 100;

const BOUNDARIES = new Set<UIMessageChunk['type']>([
  'tool-input-available',
  'tool-approval-request',
  'tool-output-available',
  'tool-output-error',
  'tool-output-denied',
  'finish-step',
  'finish',
  'error',
  'abort',
]);

type TurnEventBatch = {
  id?: DocID;
  chat: string;
  messageId: string;
  turnId: string;
  seq: number;
  chunks: UIMessageChunk[];
};

type TurnRow = { state?: string; attempt?: string | null; leaseUntil?: string | null };

export type TurnEventLog = {
  /** Copies every chunk that passes through into the log, in order. */
  tap: () => TransformStream<UIMessageChunk, UIMessageChunk>;
  /** Resolves once every chunk tapped so far is written, or dropped by the fence. */
  drain: () => Promise<void>;
};

const closedLog: TurnEventLog = {
  tap: () => new TransformStream(),
  drain: () => Promise.resolve(),
};

/**
 * Opens the replay log of the reply `messageId`. A continuation extends the reply's log, so a
 * replay rebuilds the whole reply. One whose earlier log is gone, such as after a pod was killed,
 * logs nothing: a partial log would rebuild the reply wrong. Other replies' logs are left to
 * their expiry, so a tab still replaying the turn before this one reads it to the end.
 */
export async function openTurnEventLog({
  req,
  claim,
  messageId,
  continues,
}: {
  req: FrogBotRequest;
  claim: TurnClaim;
  messageId: string;
  continues: boolean;
}): Promise<TurnEventLog> {
  const chat = String(claim.chatId);
  const logReq = await req.frogbot.createRequest({});

  if (!continues) {
    await logReq.frogbot.delete({
      collection: CHAT_TURN_EVENTS_SLUG,
      where: { and: [{ chat: { equals: chat } }, { messageId: { equals: messageId } }] },
      req: logReq,
      overrideAccess: true,
      disableTransaction: true,
    });
  }

  const last = continues ? await lastBatch({ req: logReq, chat, messageId }) : undefined;

  if (continues && !last) return closedLog;

  let seq = last ? last.seq + 1 : 0;
  let open = true;
  let pending: UIMessageChunk[] = [];
  let bytes = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let written = Promise.resolve();

  const write = async (chunks: UIMessageChunk[]) => {
    for (let attempt = 1; open; attempt++) {
      try {
        if (!(await ownsTurn({ req: logReq, claim }))) {
          open = false;

          return;
        }

        if (attempt > 1) {
          const last = await lastBatch({ req: logReq, chat, messageId });

          if (last && last.seq >= seq) {
            seq = last.seq + 1;

            if (JSON.stringify(last.chunks) === JSON.stringify(chunks)) return;
          }
        }

        await createBatch({
          req: logReq,
          batch: { chat, messageId, turnId: claim.attempt, seq, chunks },
        });

        seq++;

        return;
      } catch (error) {
        if (attempt < WRITE_ATTEMPTS) {
          await delay(WRITE_RETRY_MS * attempt);

          continue;
        }

        open = false;
        req.frogbot.logger.error({ err: error, chatId: chat }, '[frogbot] Failed to log a reply.');
      }
    }
  };

  const flush = () => {
    clearTimeout(timer);
    timer = undefined;

    if (pending.length > 0) {
      const chunks = pending;

      pending = [];
      bytes = 0;
      written = written.then(() => write(chunks));
    }

    return written;
  };

  await write([]);

  if (!open) return closedLog;

  return {
    tap: () =>
      new TransformStream({
        transform: (chunk, controller) => {
          if (open) {
            pending.push(chunk);
            bytes += JSON.stringify(chunk).length;

            if (BOUNDARIES.has(chunk.type) || bytes >= FLUSH_BYTES) void flush();
            else if (!timer) {
              timer = setTimeout(() => void flush(), TURN_EVENT_TIMING.flushMs);
              timer.unref?.();
            }
          }

          controller.enqueue(chunk);
        },
      }),
    drain: flush,
  };
}

/** Appends a settled answer to the log of the reply awaiting it, so a replay shows it answered. */
export async function appendTurnEvents({
  req,
  chatId,
  messageId,
  chunks,
}: {
  req: FrogBotRequest;
  chatId: DocID;
  messageId: string;
  chunks: UIMessageChunk[];
}): Promise<void> {
  const chat = String(chatId);
  const logReq = await req.frogbot.createRequest({});

  for (let attempt = 0; attempt < SETTLE_ATTEMPTS; attempt++) {
    const last = await lastBatch({ req: logReq, chat, messageId });

    if (!last) return;

    try {
      await createBatch({
        req: logReq,
        batch: { chat, messageId, turnId: last.turnId, seq: last.seq + 1, chunks },
      });

      return;
    } catch (error) {
      if (attempt === SETTLE_ATTEMPTS - 1) {
        req.frogbot.logger.error(
          { err: error, chatId: chat },
          '[frogbot] Failed to log an answer.',
        );
      }
    }
  }
}

export type TurnReplay = { turnId: string; messageId: string };

/**
 * The reply in progress in `chatId`, or `undefined` when no turn is running or its log never
 * opened.
 */
export async function findTurnReplay({
  req,
  chatId,
}: {
  req: FrogBotRequest;
  chatId: DocID;
}): Promise<TurnReplay | undefined> {
  const chat = String(chatId);
  const until = Date.now() + TURN_EVENT_TIMING.openWaitMs;

  for (;;) {
    const turn = await findTurnRow({ req, chat });

    if (!turn || !isRunning(turn) || !turn.attempt) return undefined;

    const { docs } = await req.frogbot.find({
      collection: CHAT_TURN_EVENTS_SLUG,
      where: { and: [{ chat: { equals: chat } }, { turnId: { equals: turn.attempt } }] },
      sort: 'seq',
      limit: 1,
      depth: 0,
      req,
      overrideAccess: true,
    });

    const first = docs[0] as TurnEventBatch | undefined;

    if (first) return { turnId: turn.attempt, messageId: first.messageId };

    if (Date.now() >= until) return undefined;

    await delay(TURN_EVENT_TIMING.followMs);
  }
}

/**
 * Every chunk of the reply from its first, then each new batch as it is written, until the turn
 * `turnId` stops running. The last read comes after the turn ends, so nothing is missed.
 */
export function replayTurnEvents({
  req,
  chatId,
  replay,
}: {
  req: FrogBotRequest;
  chatId: DocID;
  replay: TurnReplay;
}): ReadableStream<UIMessageChunk> {
  const chat = String(chatId);
  let cancelled = false;
  let seq = -1;

  const readNew = async (controller: ReadableStreamDefaultController<UIMessageChunk>) => {
    const { docs } = await req.frogbot.find({
      collection: CHAT_TURN_EVENTS_SLUG,
      where: {
        and: [
          { chat: { equals: chat } },
          { messageId: { equals: replay.messageId } },
          { seq: { greater_than: seq } },
        ],
      },
      sort: 'seq',
      pagination: false,
      depth: 0,
      req,
      overrideAccess: true,
    });

    for (const batch of docs as TurnEventBatch[]) {
      batch.chunks.forEach((chunk) => controller.enqueue(chunk));
      seq = batch.seq;
    }

    return docs.length;
  };

  return new ReadableStream<UIMessageChunk>({
    start: (controller) => {
      void (async () => {
        try {
          while (!cancelled) {
            if ((await readNew(controller)) > 0) continue;

            const turn = await findTurnRow({ req, chat });

            if (!turn || turn.attempt !== replay.turnId || !isRunning(turn)) {
              await readNew(controller);
              break;
            }

            await delay(TURN_EVENT_TIMING.followMs);
          }

          if (!cancelled) controller.close();
        } catch (error) {
          if (!cancelled) controller.error(error);
        }
      })();
    },
    cancel: () => {
      cancelled = true;
    },
  });
}

export type TurnLog = {
  messageId: string;
  batches: Array<{ seq: number; chunks: UIMessageChunk[] }>;
};

/**
 * The whole log of the reply the turn `turnId` wrote to, oldest batch first, or `undefined` when
 * that turn logged nothing.
 */
export async function readTurnLog({
  req,
  chatId,
  turnId,
}: {
  req: FrogBotRequest;
  chatId: DocID;
  turnId: string;
}): Promise<TurnLog | undefined> {
  const chat = String(chatId);
  const { docs } = await req.frogbot.find({
    collection: CHAT_TURN_EVENTS_SLUG,
    where: { and: [{ chat: { equals: chat } }, { turnId: { equals: turnId } }] },
    sort: 'seq',
    limit: 1,
    depth: 0,
    req,
    overrideAccess: true,
  });

  const first = docs[0] as TurnEventBatch | undefined;

  if (!first) return undefined;

  const all = await req.frogbot.find({
    collection: CHAT_TURN_EVENTS_SLUG,
    where: { and: [{ chat: { equals: chat } }, { messageId: { equals: first.messageId } }] },
    sort: 'seq',
    pagination: false,
    depth: 0,
    req,
    overrideAccess: true,
  });

  return {
    messageId: first.messageId,
    batches: (all.docs as TurnEventBatch[]).map(({ seq, chunks }) => ({ seq, chunks })),
  };
}

/** The first of `turnIds` that logged anything in `chatId`. */
export async function findLoggedTurn({
  req,
  chatId,
  turnIds,
}: {
  req: FrogBotRequest;
  chatId: DocID;
  turnIds: Array<string | undefined>;
}): Promise<string | undefined> {
  for (const turnId of turnIds) {
    if (!turnId) continue;

    const { totalDocs } = await req.frogbot.count({
      collection: CHAT_TURN_EVENTS_SLUG,
      where: { and: [{ chat: { equals: String(chatId) } }, { turnId: { equals: turnId } }] },
      req,
      overrideAccess: true,
    });

    if (totalDocs > 0) return turnId;
  }

  return undefined;
}

/** Deletes the batches of the reply `messageId`'s log after `after`, or all of them without it. */
export async function truncateTurnLog({
  req,
  chatId,
  messageId,
  after,
}: {
  req: FrogBotRequest;
  chatId: DocID;
  messageId: string;
  after?: number;
}): Promise<void> {
  await req.frogbot.delete({
    collection: CHAT_TURN_EVENTS_SLUG,
    where: {
      and: [
        { chat: { equals: String(chatId) } },
        { messageId: { equals: messageId } },
        ...(after === undefined ? [] : [{ seq: { greater_than: after } }]),
      ],
    },
    req: await req.frogbot.createRequest({}),
    overrideAccess: true,
    disableTransaction: true,
  });
}

/** Deletes `chatId`'s log now, such as when its turn's lease expired mid-reply. */
export async function deleteTurnEvents({
  req,
  chatId,
}: {
  req: FrogBotRequest;
  chatId: DocID;
}): Promise<void> {
  await req.frogbot.delete({
    collection: CHAT_TURN_EVENTS_SLUG,
    where: { chat: { equals: String(chatId) } },
    req: await req.frogbot.createRequest({}),
    overrideAccess: true,
    disableTransaction: true,
  });
}

type Expiries = { timers: Set<NodeJS.Timeout>; running: Set<Promise<void>> };

const expiries = new WeakMap<FrogBot, Expiries>();

/** Deletes `chatId`'s log after the grace period, unless a turn has started again by then. */
export function expireTurnEvents({ req, chatId }: { req: FrogBotRequest; chatId: DocID }): void {
  const { frogbot } = req;
  const { timers, running } = expiries.get(frogbot) ?? { timers: new Set(), running: new Set() };

  expiries.set(frogbot, { timers, running });

  const timer = setTimeout(() => {
    const expiry = deleteIdleLog({ frogbot, chatId })
      .catch((error: unknown) => {
        frogbot.logger.error({ err: error, chatId }, '[frogbot] Failed to expire a reply log.');
      })
      .finally(() => running.delete(expiry));

    timers.delete(timer);
    running.add(expiry);
  }, TURN_EVENT_TIMING.graceMs);

  timer.unref?.();
  timers.add(timer);
}

/**
 * Drops the log deletions `frogbot` still has planned and waits for those under way, so none runs
 * against a closed database. A dropped log goes when its chat's next turn ends.
 */
export async function cancelTurnEventExpiry(frogbot: FrogBot): Promise<void> {
  const planned = expiries.get(frogbot);

  if (!planned) return;

  expiries.delete(frogbot);
  planned.timers.forEach((timer) => clearTimeout(timer));

  await Promise.all(planned.running);
}

async function deleteIdleLog({ frogbot, chatId }: { frogbot: FrogBot; chatId: DocID }) {
  const req = await frogbot.createRequest({});
  const turn = await findTurnRow({ req, chat: String(chatId) });

  if (turn && turn.state !== 'idle') return;

  await deleteTurnEvents({ req, chatId });
}

async function ownsTurn({ req, claim }: { req: FrogBotRequest; claim: TurnClaim }) {
  const turn = await findTurnRow({ req, chat: String(claim.chatId) });

  return turn?.state === 'running' && turn.attempt === claim.attempt;
}

async function lastBatch({
  req,
  chat,
  messageId,
}: {
  req: FrogBotRequest;
  chat: string;
  messageId: string;
}): Promise<TurnEventBatch | undefined> {
  const { docs } = await req.frogbot.find({
    collection: CHAT_TURN_EVENTS_SLUG,
    where: { and: [{ chat: { equals: chat } }, { messageId: { equals: messageId } }] },
    sort: '-seq',
    limit: 1,
    depth: 0,
    req,
    overrideAccess: true,
  });

  return docs[0] as TurnEventBatch | undefined;
}

async function createBatch({ req, batch }: { req: FrogBotRequest; batch: TurnEventBatch }) {
  await req.frogbot.create({
    collection: CHAT_TURN_EVENTS_SLUG,
    data: batch,
    req,
    overrideAccess: true,
    disableTransaction: true,
  });
}

async function findTurnRow({
  req,
  chat,
}: {
  req: FrogBotRequest;
  chat: string;
}): Promise<TurnRow | null> {
  return (await req.frogbot.findByID({
    collection: CHAT_TURNS_SLUG,
    id: chat,
    depth: 0,
    disableErrors: true,
    req,
    overrideAccess: true,
  })) as TurnRow | null;
}

function isRunning(turn: TurnRow): boolean {
  return (
    turn.state === 'running' &&
    Boolean(turn.leaseUntil) &&
    new Date(turn.leaseUntil!).getTime() > Date.now()
  );
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms).unref?.();
  });
}
