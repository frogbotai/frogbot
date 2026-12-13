import { FROGBOT_QUEUE, type FrogBotConfig, type FrogBotRequest } from 'frogbot';

import { MENTIONS_WRITE } from '../indexing/hooks.js';
import type { MentionsConfig } from '../types.js';
import { answerBody } from './text.js';

type Task = NonNullable<NonNullable<FrogBotConfig['jobs']>['tasks']>[number];

type Id = number | string;

type Doc = Record<string, unknown> & { id: Id };

/** Fields of an answer comment's `agent` group. */
export type AnswerAgent = {
  chat?: null | string;
  link?: null | string;
  /** The id of the chat message that asked, so the answer is the reply to it and no other. */
  message?: null | string;
  name?: null | string;
  slug: string;
  status: 'done' | 'failed' | 'needs-you' | 'working';
};

/** The task that settles answer comments whose chat moved on, every minute on FrogBot's queue. */
export const SETTLE_TASK = 'mentionsSettleAnswers';

const STALE_MS = 24 * 60 * 60 * 1000;

const BATCH = 100;

type Part = {
  approval?: { isAutomatic?: boolean };
  providerExecuted?: boolean;
  state?: string;
  text?: string;
  toolCallId?: string;
  type: string;
};

type Message = Doc & {
  usage?: null | { model?: null | string };
  parts?: Part[];
  role?: string;
  settlements?: null | Record<string, unknown>;
};

function isPending(message: Message) {
  return (part: Part) =>
    (part.type === 'dynamic-tool' || part.type.startsWith('tool-')) &&
    (part.state === 'input-available' ||
      (part.state === 'approval-requested' && part.approval?.isAutomatic !== true)) &&
    part.providerExecuted !== true &&
    !(part.toolCallId && message.settlements?.[part.toolCallId]);
}

async function replyTo(args: {
  chat: string;
  id: string;
  req: FrogBotRequest;
  slug: string;
}): Promise<Message | undefined> {
  const { chat, id, req, slug } = args;
  const { docs: asked } = await req.frogbot.find({
    collection: slug,
    depth: 0,
    limit: 1,
    overrideAccess: true,
    req,
    select: { createdAt: true, status: true },
    where: { and: [{ chat: { equals: chat } }, { id: { equals: id } }] },
  });

  const at = asked[0]?.createdAt;

  if (typeof at !== 'string' || asked[0]?.status === 'queued') return undefined;

  const { docs } = await req.frogbot.find({
    collection: slug,
    depth: 0,
    limit: 1,
    overrideAccess: true,
    req,
    sort: 'createdAt',
    where: {
      and: [
        { chat: { equals: chat } },
        { role: { equals: 'assistant' } },
        { createdAt: { greater_than: at } },
      ],
    },
  });

  return docs[0];
}

/** Writes the answer comment's status, and its body when given. Indexes and wakes nothing. */
export async function writeAnswer(args: {
  agent: AnswerAgent;
  body?: string;
  config: MentionsConfig;
  id: Id;
  req: FrogBotRequest;
}): Promise<void> {
  const { agent, body, config, id, req } = args;

  if (!config.commentsSlug) return;

  await req.frogbot.update({
    collection: config.commentsSlug,
    context: { [MENTIONS_WRITE]: true },
    data: { agent, ...(body === undefined ? {} : { body: answerBody(body) }) },
    depth: 0,
    id,
    overrideAccess: true,
    req,
  });
}

function messagesSlug(req: FrogBotRequest): string | undefined {
  const chat = req.frogbot.config.chat;

  return chat.enabled ? chat.messagesSlug : undefined;
}

/**
 * Brings an answer comment in line with its chat: `needs-you` while the turn waits on an approval
 * or a question, the final text and `done` once the turn has finished, and `failed` when no turn
 * answered within a day. Only messages newer than the comment count, so a continued chat's older
 * answers never stand in for this one.
 */
export async function settleAnswer(args: {
  answer: Doc;
  config: MentionsConfig;
  req: FrogBotRequest;
}): Promise<void> {
  const { answer, config, req } = args;
  const agent = answer.agent as AnswerAgent | undefined;
  const slug = messagesSlug(req);

  if (!agent || (agent.status !== 'working' && agent.status !== 'needs-you')) return;

  const stale = Date.now() - Date.parse(String(answer.createdAt)) > STALE_MS;
  const fail = () =>
    writeAnswer({
      agent: { ...agent, status: 'failed' },
      body: `${agent.name ?? agent.slug} didn't finish. Open the chat to try again.`,
      config,
      id: answer.id,
      req,
    });

  if (!agent.chat || !agent.message || !slug) {
    if (stale) await fail();

    return;
  }

  const message = await replyTo({ chat: agent.chat, id: agent.message, req, slug });
  const parts = message?.parts ?? [];

  if (message?.role === 'assistant' && parts.some(isPending(message))) {
    if (agent.status !== 'needs-you') {
      await writeAnswer({ agent: { ...agent, status: 'needs-you' }, config, id: answer.id, req });
    }

    return;
  }

  if (message?.role !== 'assistant' || !message.usage?.model) {
    if (stale) await fail();
    else if (agent.status !== 'working') {
      await writeAnswer({ agent: { ...agent, status: 'working' }, config, id: answer.id, req });
    }

    return;
  }

  const text = parts
    .filter((part) => part.type === 'text' && typeof part.text === 'string')
    .map((part) => part.text!.trim())
    .filter(Boolean)
    .join('\n\n');

  await writeAnswer({
    agent: { ...agent, status: 'done' },
    body: text || `${agent.name ?? agent.slug} finished. Open the chat to see what it did.`,
    config,
    id: answer.id,
    req,
  });
}

/** Settles every answer comment still working or waiting on the person who asked. */
export async function settleAnswers(req: FrogBotRequest, config: MentionsConfig): Promise<void> {
  if (!config.commentsSlug) return;

  const { docs } = await req.frogbot.find({
    collection: config.commentsSlug,
    depth: 0,
    limit: BATCH,
    overrideAccess: true,
    req,
    sort: 'createdAt',
    where: { 'agent.status': { in: ['working', 'needs-you'] } },
  });

  for (const answer of docs as Doc[]) {
    await settleAnswer({ answer, config, req }).catch((error: unknown) =>
      req.frogbot.logger.error(
        { answer: answer.id, err: error },
        '[plugin-mentions] An answer comment could not be settled.',
      ),
    );
  }
}

/**
 * The per-minute task that settles answer comments. Being scheduled on FrogBot's queue also turns
 * on FrogBot's runner, which runs the wake jobs.
 */
export function settleTask(config: MentionsConfig): Task {
  return {
    slug: SETTLE_TASK,
    retries: 0,
    schedule: [{ cron: '* * * * *', queue: FROGBOT_QUEUE }],
    handler: async ({ req }) => {
      await settleAnswers(req, config);

      return { output: {} };
    },
  } as Task;
}
