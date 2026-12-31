import type { UIMessage } from 'ai';

import { hasAgentAccess } from '../../agents/service.js';
import type { AgentInstance, AgentSelection } from '../../agents/types.js';
import type { DocID } from '../../collections/config/types.js';
import type { FrogBot } from '../../frogbot.js';
import type { FrogBotRequest } from '../../types/request.js';
import { canWriteChat, chatOwnerId } from '../access/canWriteChat.js';
import type { ChatDocument } from '../findChat.js';
import { messagesToUIMessages } from '../messagesToUIMessages.js';
import { canRunLater, requestForActor } from './actor.js';
import { holdDrain } from './drain.js';
import { hostTurn, isRunningElsewhere } from './hostTurn.js';
import type { TurnMessageDocument } from './messages.js';
import { loadChatHistory, messagesConfig, updateMessageIfVersion } from './messages.js';
import { readSelection } from './selection.js';
import { claimTurn, findTurn, releaseTurn } from './state.js';
import { allClientTools } from './streamTurn.js';
import {
  chargeThreadWake,
  DEFAULT_MAX_WAKES,
  holdsThreadResults,
  isThreadNotice,
  refundThreadWake,
  resetThreadWakes,
  usesThreads,
} from './threadWakes.js';
import type { MessageDelivery, TurnActor, TurnClaim } from './types.js';

export type TurnRunnerArgs = {
  req: FrogBotRequest;
  agent: AgentInstance;
  chat: ChatDocument;
  claim: TurnClaim;
  uiMessages: UIMessage[];
  selection: AgentSelection;
};

export type SteerMessage = {
  message: UIMessage;
  selection: AgentSelection;
};

export type TurnRunner = {
  schedule?: (args: { chatId: DocID }) => Promise<boolean>;
  run: (args: TurnRunnerArgs) => Promise<boolean>;
};

const runners = new WeakMap<FrogBot, TurnRunner>();

export function registerTurnRunner(frogbot: FrogBot, runner: TurnRunner): () => void {
  runners.set(frogbot, runner);

  return () => {
    if (runners.get(frogbot) === runner) runners.delete(frogbot);
  };
}

/**
 * Runs the chat's oldest queued message as the next turn. With `after`, runs the oldest one sent
 * after that time and leaves earlier ones queued, as a stopped turn does; only web chats can be
 * stopped, so that path skips the channel runner's schedule. A draining server waits for it.
 */
export async function promoteQueuedMessage({
  req,
  chatId,
  after,
  attended,
}: {
  req: FrogBotRequest;
  chatId: DocID;
  after?: string;
  /** A person asked for this turn, as a resume does: held thread results run, and no wake-up is counted. */
  attended?: true;
}): Promise<void> {
  const log = (error: unknown) => {
    req.frogbot.logger.error({ err: error, chatId }, '[frogbot] Failed to run a queued message.');
  };

  try {
    if (!after && !attended && (await runners.get(req.frogbot)?.schedule?.({ chatId }))) return;
  } catch (error) {
    log(error);
  }

  holdDrain(
    runQueuedTurn({ frogbot: req.frogbot, chatId, after, ...(attended ? { attended } : {}) }).catch(
      log,
    ),
  );
}

export async function runQueuedTurn({
  frogbot,
  chatId,
  after,
  attended,
  claimed,
}: {
  frogbot: FrogBot;
  chatId: DocID;
  after?: string;
  attended?: true;
  /** The chat's turn, already claimed by the caller, as a resume does; it is released if nothing runs. */
  claimed?: TurnClaim;
}): Promise<void> {
  const baseReq = await frogbot.createRequest({});
  const findNext = () => findNextQueued({ req: baseReq, chatId, after, attended });

  if (!claimed && !(await findNext())) return;

  const claim = claimed ?? (await claimTurn({ req: baseReq, chatId, from: 'idle' }));

  if (!claim) return;

  let started = false;
  let unreadWake = false;
  let promoteNext = false;
  let ranNothing = false;

  try {
    const next = await findNext();

    if (!next) {
      ranNothing = true;

      return;
    }

    const { chat, agent, message, queued, maxWakes } = next;
    const req = await requestForActor({ frogbot, chat, actor: message.author });

    if (
      !(isThreadNotice(message) ? isOwnNotice({ chat, message }) : canWriteChat({ req, chat })) ||
      !(await hasAgentAccess({ req, agent })) ||
      (agent.config.mode === 'subagent' && !chat.channelKey && message.author?.via !== 'code')
    ) {
      promoteNext = await discardQueuedMessage({ req: baseReq, message });

      return;
    }

    const wake = isThreadNotice(message);
    const notices = wake || isPersonMessage(message) ? queued.filter(isThreadNotice) : [];

    if (wake && !attended) {
      if (!(await chargeThreadWake({ req: baseReq, claim, maxWakes }))) return;

      unreadWake = true;
    }

    const createdAt = new Date().toISOString();
    const activated = await updateMessageIfVersion({
      req: baseReq,
      message,
      data: { status: 'active', delivery: null, createdAt },
    });

    if (!activated) {
      promoteNext = true;

      return;
    }

    unreadWake = false;

    await activateNotices({
      req: baseReq,
      notices: notices.filter((queuedMessage) => queuedMessage !== message),
      createdAt: wake ? createdAt : steerCreatedAt(createdAt),
    });

    const uiMessages = await loadChatHistory({ req, chatId, tools: agent.aiAgent.tools });
    const selection = readSelection(message);
    const runner = chat.channelKey ? runners.get(frogbot) : undefined;

    started = true;

    if (runner && (await runner.run({ req, agent, chat, claim, uiMessages, selection }))) return;

    const turn = await hostTurn({
      req,
      agent,
      claim,
      uiMessages,
      selection,
      clientTools: chat.channelKey ? { kinds: [] } : allClientTools(agent),
    }).catch((error: unknown) => {
      if (isRunningElsewhere(error)) return undefined;

      throw error;
    });

    await turn?.persistence;
  } finally {
    if (!started) {
      if (unreadWake) await refundThreadWake({ req: baseReq, claim });

      const released = await releaseTurn({ req: baseReq, claim, state: 'idle' });

      if (released && promoteNext) await promoteQueuedMessage({ req: baseReq, chatId });

      if (released && ranNothing) {
        await runQueuedTurn({ frogbot, chatId, after });
      }
    }
  }
}

type NextQueued = {
  chat: ChatDocument;
  agent: AgentInstance;
  message: TurnMessageDocument;
  queued: TurnMessageDocument[];
  maxWakes: number;
};

async function findNextQueued({
  req,
  chatId,
  after,
  attended,
}: {
  req: FrogBotRequest;
  chatId: DocID;
  after?: string;
  attended?: true;
}): Promise<NextQueued | undefined> {
  const { frogbot } = req;
  const queued = await findQueuedMessages({ req, chatId, after });

  if (queued.length === 0) return undefined;

  const chat = (await frogbot.findByID({
    collection: messagesConfig(req).chatsSlug,
    id: chatId,
    depth: 0,
    disableErrors: true,
    req,
    overrideAccess: true,
  })) as ChatDocument | null;

  const agent = chat?.agent ? frogbot.agents[chat.agent] : undefined;

  if (!chat || !agent) return undefined;

  const maxWakes = agent.config.coordinator?.maxWakes ?? DEFAULT_MAX_WAKES;
  const row = attended || !usesThreads(frogbot.config) ? null : await findTurn({ req, chatId });

  if (row?.threadsHeld === true && !after) return undefined;

  const held =
    !attended && queued.some(isThreadNotice) && holdsThreadResults({ turn: row, maxWakes });

  const message = attended
    ? queued.find(isThreadNotice)
    : held
      ? queued.find((queuedMessage) => !isThreadNotice(queuedMessage))
      : queued[0];

  return message && { chat, agent, message, queued, maxWakes };
}

/**
 * Delivers the thread results waiting in `chatId` in one turn a person asked for, with no wake-up
 * counted, and sets the count back to zero. `false`, and nothing changed, when the chat is running a
 * turn or waiting on a person. Messages a person queued stay queued.
 */
export async function resumeThreadResults({
  req,
  chatId,
}: {
  req: FrogBotRequest;
  chatId: DocID;
}): Promise<boolean> {
  const claim = await claimTurn({ req, chatId, from: 'idle' });

  if (!claim) return false;

  await resetThreadWakes({ req, chatId });

  holdDrain(
    runQueuedTurn({ frogbot: req.frogbot, chatId, attended: true, claimed: claim }).catch(
      (error: unknown) => {
        req.frogbot.logger.error({ err: error, chatId }, '[frogbot] Failed to resume a chat.');
      },
    ),
  );

  return true;
}

function isOwnNotice({
  chat,
  message,
}: {
  chat: ChatDocument;
  message: TurnMessageDocument;
}): boolean {
  const owner = chatOwnerId(chat);

  return owner !== null && String(message.author?.user?.id ?? '') === String(owner);
}

/**
 * Where a steer lands in the history: just before the reply it joined (created at
 * `replyCreatedAt`), so it reads as part of that reply's turn rather than a send of its own.
 */
export function steerCreatedAt(replyCreatedAt: string): string {
  return new Date(new Date(replyCreatedAt).getTime() - 1).toISOString();
}

export async function promoteSteerMessages({
  req,
  chatId,
  before,
  actor,
}: {
  req: FrogBotRequest;
  chatId: DocID;
  before?: string;
  actor: TurnActor;
}): Promise<SteerMessage[]> {
  if (!canRunLater(req)) return [];

  const messages = (await findQueuedMessages({ req, chatId, delivery: 'steer' })).filter(
    (message) => isSameActor(message.author, actor),
  );

  if (messages.length === 0) return [];

  const createdAt = before ? steerCreatedAt(before) : new Date().toISOString();

  const promoted: TurnMessageDocument[] = [];

  for (const message of messages) {
    const activated = await updateMessageIfVersion({
      req,
      message,
      data: { status: 'active', delivery: null, createdAt },
    });

    if (activated) promoted.push(message);
  }

  return promoted.map((message) => ({
    message: messagesToUIMessages([message])[0],
    selection: readSelection(message),
  }));
}

/**
 * Hands the thread results queued in `chatId` to the turn a person's message starts, saved just
 * before that message, so the agent answers the person with them and no wake-up is counted.
 */
export async function deliverThreadNotices({
  req,
  chatId,
}: {
  req: FrogBotRequest;
  chatId: DocID;
}): Promise<void> {
  const notices = (await findQueuedMessages({ req, chatId })).filter(isThreadNotice);

  await activateNotices({ req, notices, createdAt: new Date().toISOString() });
}

/**
 * How many thread results wait in `chatId` for a person, because the chat ran `maxWakes` turns on
 * its own or was stopped: 0 when none are held, even while some wait for a turn in progress.
 */
export async function countHeldThreadResults({
  req,
  chatId,
  maxWakes,
}: {
  req: FrogBotRequest;
  chatId: DocID;
  maxWakes: number;
}): Promise<number> {
  const notices = (await findQueuedMessages({ req, chatId })).filter(isThreadNotice);

  if (notices.length === 0) return 0;

  return holdsThreadResults({ turn: await findTurn({ req, chatId }), maxWakes })
    ? notices.length
    : 0;
}

async function activateNotices({
  req,
  notices,
  createdAt,
}: {
  req: FrogBotRequest;
  notices: TurnMessageDocument[];
  createdAt: string;
}): Promise<void> {
  for (const notice of notices) {
    await updateMessageIfVersion({
      req,
      message: notice,
      data: { status: 'active', delivery: null, createdAt },
    });
  }
}

function isPersonMessage(message: TurnMessageDocument): boolean {
  return message.role === 'user' && message.author?.via !== 'code';
}

export async function updateQueuedMessage({
  req,
  message,
  parts,
  delivery,
}: {
  req: FrogBotRequest;
  message: TurnMessageDocument;
  parts?: UIMessage['parts'];
  delivery?: MessageDelivery;
}): Promise<boolean> {
  return updateMessageIfVersion({
    req,
    message,
    data: {
      ...(parts ? { parts } : {}),
      ...(delivery ? { delivery } : {}),
    },
  });
}

export async function discardQueuedMessage({
  req,
  message,
}: {
  req: FrogBotRequest;
  message: TurnMessageDocument;
}): Promise<boolean> {
  return updateMessageIfVersion({
    req,
    message,
    data: { deletedAt: new Date().toISOString() },
  });
}

export function isSameActor(a: TurnActor | null | undefined, b: TurnActor): boolean {
  return (
    (a?.user?.collection ?? '') === (b.user?.collection ?? '') &&
    String(a?.user?.id ?? '') === String(b.user?.id ?? '') &&
    (a?.channel?.id ?? '') === (b.channel?.id ?? '')
  );
}

async function findQueuedMessages({
  req,
  chatId,
  delivery,
  after,
}: {
  req: FrogBotRequest;
  chatId: DocID;
  delivery?: MessageDelivery;
  after?: string;
}): Promise<TurnMessageDocument[]> {
  const result = await req.frogbot.find({
    collection: messagesConfig(req).messagesSlug,
    where: {
      and: [
        { chat: { equals: chatId } },
        { status: { equals: 'queued' } },
        ...(delivery ? [{ delivery: { equals: delivery } }] : []),
        ...(after ? [{ createdAt: { greater_than: after } }] : []),
      ],
    },
    sort: ['createdAt', 'id'],
    pagination: false,
    depth: 0,
    req,
    overrideAccess: true,
  });

  return result.docs as TurnMessageDocument[];
}
