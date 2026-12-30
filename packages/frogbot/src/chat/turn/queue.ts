import type { UIMessage } from 'ai';

import { hasAgentAccess } from '../../agents/service.js';
import type { AgentInstance, AgentSelection } from '../../agents/types.js';
import type { DocID } from '../../collections/config/types.js';
import type { FrogBot } from '../../frogbot.js';
import type { FrogBotRequest } from '../../types/request.js';
import { canWriteChat } from '../access/canWriteChat.js';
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
}: {
  req: FrogBotRequest;
  chatId: DocID;
  after?: string;
}): Promise<void> {
  const log = (error: unknown) => {
    req.frogbot.logger.error({ err: error, chatId }, '[frogbot] Failed to run a queued message.');
  };

  try {
    if (!after && (await runners.get(req.frogbot)?.schedule?.({ chatId }))) return;
  } catch (error) {
    log(error);
  }

  holdDrain(runQueuedTurn({ frogbot: req.frogbot, chatId, after }).catch(log));
}

export async function runQueuedTurn({
  frogbot,
  chatId,
  after,
}: {
  frogbot: FrogBot;
  chatId: DocID;
  after?: string;
}): Promise<void> {
  const baseReq = await frogbot.createRequest({});
  const queued = await findQueuedMessages({ req: baseReq, chatId, after });

  if (queued.length === 0) return;

  const claim = await claimTurn({ req: baseReq, chatId, from: 'idle' });

  if (!claim) return;

  let started = false;
  let promoteNext = false;

  try {
    const chat = (await frogbot.findByID({
      collection: messagesConfig(baseReq).chatsSlug,
      id: chatId,
      depth: 0,
      disableErrors: true,
      req: baseReq,
      overrideAccess: true,
    })) as ChatDocument | null;

    const agent = chat?.agent ? frogbot.agents[chat.agent] : undefined;

    if (!chat || !agent) return;

    const maxWakes = agent.config.threads?.maxWakes ?? DEFAULT_MAX_WAKES;
    const held = queued.some(isThreadNotice)
      ? holdsThreadResults({ turn: await findTurn({ req: baseReq, chatId }), maxWakes })
      : false;

    const message = held
      ? queued.find((queuedMessage) => !isThreadNotice(queuedMessage))
      : queued[0];

    if (!message) return;

    const req = await requestForActor({ frogbot, chat, actor: message.author });

    if (
      !canWriteChat({ req, chat }) ||
      !(await hasAgentAccess({ req, agent })) ||
      (agent.config.mode === 'subagent' && !chat.channelKey && message.author?.via !== 'code')
    ) {
      promoteNext = await discardQueuedMessage({ req: baseReq, message });

      return;
    }

    const notices = isThreadNotice(message) ? queued.filter(isThreadNotice) : [];

    if (notices.length > 0 && !(await chargeThreadWake({ req: baseReq, claim, maxWakes }))) {
      return;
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

    for (const notice of notices.filter((queuedMessage) => queuedMessage !== message)) {
      await updateMessageIfVersion({
        req: baseReq,
        message: notice,
        data: { status: 'active', delivery: null, createdAt },
      });
    }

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
      const released = await releaseTurn({ req: baseReq, claim, state: 'idle' });

      if (released && promoteNext) await promoteQueuedMessage({ req: baseReq, chatId });
    }
  }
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
