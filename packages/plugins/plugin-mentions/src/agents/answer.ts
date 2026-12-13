import { FROGBOT_QUEUE, type FrogBotConfig, type FrogBotRequest } from 'frogbot';
import { findTurnState } from 'frogbot/internal';

import { MENTIONS_WRITE } from '../indexing/hooks.js';
import type { MentionsConfig } from '../types.js';
import { answerBody } from './text.js';

type Task = NonNullable<NonNullable<FrogBotConfig['jobs']>['tasks']>[number];

type Id = number | string;

type Doc = Record<string, unknown> & { id: Id };

/** Fields of an answer comment's `agent` group. Its `link` is built from `chat` on read. */
export type AnswerAgent = {
  chat?: null | string;
  /** The id of the chat message that asked, so the answer is the reply to it and no other. */
  message?: null | string;
  name?: null | string;
  slug: string;
  status: 'done' | 'failed' | 'needs-you' | 'working';
};

/** The task that settles answer comments whose chat moved on, every minute on FrogBot's queue. */
export const SETTLE_TASK = 'mentionsSettleAnswers';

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
  createdAt?: string;
  parts?: Part[];
  role?: string;
  settlements?: null | Record<string, unknown>;
  status?: string;
};

function isPending(message: Message) {
  return (part: Part) =>
    (part.type === 'dynamic-tool' || part.type.startsWith('tool-')) &&
    (part.state === 'input-available' ||
      (part.state === 'approval-requested' && part.approval?.isAutomatic !== true)) &&
    part.providerExecuted !== true &&
    !(part.toolCallId && message.settlements?.[part.toolCallId]);
}

async function firstAfter(args: {
  chat: string;
  at: string;
  req: FrogBotRequest;
  role?: string;
  slug: string;
}): Promise<Message | undefined> {
  const { at, chat, req, role, slug } = args;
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
        { status: { not_equals: 'queued' } },
        { createdAt: { greater_than: at } },
        ...(role ? [{ role: { equals: role } }] : []),
      ],
    },
  });

  return docs[0];
}

async function turnOf(args: {
  chat: string;
  id: string;
  req: FrogBotRequest;
  slug: string;
}): Promise<
  | { reply?: Message; state: 'ended' }
  | { reply: Message; state: 'awaiting' }
  | { state: 'queued' }
  | { state: 'running' }
> {
  const { chat, id, req, slug } = args;
  const asked = (await req.frogbot.findByID({
    collection: slug,
    depth: 0,
    disableErrors: true,
    id,
    overrideAccess: true,
    req,
  })) as Message | null;

  if (asked && String(asked.chat) !== chat) return { state: 'ended' };

  if (asked?.status === 'queued') return { state: 'queued' };

  const at = typeof asked?.createdAt === 'string' ? asked.createdAt : undefined;
  const reply = at ? await firstAfter({ at, chat, req, role: 'assistant', slug }) : undefined;
  const later = reply?.createdAt && (await firstAfter({ at: reply.createdAt, chat, req, slug }));

  if (!at || later) return { reply, state: 'ended' };

  const state = await findTurnState({ chatId: chat, req });

  if (state === 'running') return { state: 'running' };

  if (state === 'awaiting' && reply && (reply.parts ?? []).some(isPending(reply))) {
    return { reply, state: 'awaiting' };
  }

  return { reply, state: 'ended' };
}

/**
 * Writes the answer comment's status, and its body when given. Indexes and wakes nothing. An
 * answer deleted meanwhile is left deleted.
 */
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
    overrideAccess: true,
    req,
    where: { id: { equals: id } },
  });
}

function messagesSlug(req: FrogBotRequest): string | undefined {
  const chat = req.frogbot.config.chat;

  return chat.enabled ? chat.messagesSlug : undefined;
}

/**
 * Brings an answer comment in line with its turn: `working` while the turn is queued or running,
 * `needs-you` while it waits on an approval or a question, and the reply's text with `done` once
 * the turn has ended, or `failed` when it ended without a reply. Only the reply to the message
 * that asked counts, so a continued chat's other answers never stand in for this one. An answer
 * whose chat hasn't started is left to the wake job.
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

  if (!agent.chat || !agent.message || !slug) return;

  const write = (status: AnswerAgent['status'], body?: string) =>
    agent.status === status && body === undefined
      ? Promise.resolve()
      : writeAnswer({ agent: { ...agent, status }, body, config, id: answer.id, req });

  const turn = await turnOf({ chat: agent.chat, id: agent.message, req, slug });
  const name = agent.name ?? agent.slug;

  if (turn.state === 'queued' || turn.state === 'running') return write('working');

  if (turn.state === 'awaiting') return write('needs-you');

  if (!turn.reply) return write('failed', `${name} didn't finish. Open the chat to try again.`);

  const parts: Part[] = turn.reply.parts ?? [];
  const text = parts
    .filter((part) => part.type === 'text' && typeof part.text === 'string')
    .map((part) => part.text!.trim())
    .filter(Boolean)
    .join('\n\n');

  return write('done', text || `${name} finished. Open the chat to see what it did.`);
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
