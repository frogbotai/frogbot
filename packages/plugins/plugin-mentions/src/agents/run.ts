import { randomUUID } from 'node:crypto';

import type { AgentInstance, FrogBotConfig, FrogBotRequest } from 'frogbot';
import { canUseAgent, isClientTool, toPayloadRequest } from 'frogbot/internal';

import type { MentionsConfig } from '../types.js';
import { type AnswerAgent, settleAnswer, writeAnswer } from './answer.js';
import { agentName, chatAgent, MENTIONS_RUN, WAKE_TASK, type WakeInput } from './queue.js';
import { wakeMessage } from './text.js';

type Task = NonNullable<NonNullable<FrogBotConfig['jobs']>['tasks']>[number];

type Id = number | string;

type Doc = Record<string, unknown> & { id: Id };

function valueAt(doc: Record<string, unknown>, path: string): unknown {
  return path
    .split('.')
    .reduce<unknown>(
      (value, key) =>
        value && typeof value === 'object' ? (value as Record<string, unknown>)[key] : undefined,
      doc,
    );
}

function idFor(req: FrogBotRequest, collection: string, id: Id): Id {
  const payload = toPayloadRequest(req).payload;
  const type = payload.collections[collection]?.customIDType ?? payload.db.defaultIDType;

  return type === 'number' ? Number(id) : String(id);
}

function titleOf(req: FrogBotRequest, collection: string, doc: Doc | null): string | undefined {
  const field = toPayloadRequest(req).payload.collections[collection]?.config.admin?.useAsTitle;
  const value = field && doc ? doc[field] : undefined;

  return typeof value === 'string' && value.trim() ? value : undefined;
}

async function threadChat(args: {
  answer: Id;
  commentsSlug: string;
  input: WakeInput;
  req: FrogBotRequest;
  runReq: FrogBotRequest;
  chatsSlug: string;
}): Promise<Id | undefined> {
  const { answer, commentsSlug, input, req, runReq, chatsSlug } = args;
  const { docs } = await req.frogbot.find({
    collection: commentsSlug,
    depth: 0,
    limit: 1,
    overrideAccess: true,
    req,
    sort: '-createdAt',
    where: {
      and: [
        { collection: { equals: input.source.relationTo } },
        { documentId: { equals: String(input.source.value) } },
        { 'agent.slug': { equals: input.agent } },
        { 'agent.chat': { exists: true } },
        { author: { equals: input.user.id } },
        { id: { not_equals: answer } },
      ],
    },
  });

  const chat = (docs[0]?.agent as AnswerAgent | undefined)?.chat;

  if (!chat) return undefined;

  const id = idFor(req, chatsSlug, chat);
  const found = await req.frogbot
    .findByID({
      collection: chatsSlug,
      depth: 0,
      disableErrors: true,
      id,
      overrideAccess: false,
      req: runReq,
      select: { agent: true },
    })
    .catch(() => null);

  return found && found.agent === input.agent ? id : undefined;
}

/**
 * Runs one agent chip as a chat turn (req 20 to 23): loads the person who saved, rechecks that they
 * may use the agent, reads the text as they can, and sends the chip's paragraph with a pointer to
 * the record. The turn lands in that person's chat, so its approvals and questions wait for them
 * there, as in a turn they started. A chip in a comment continues the chat of an earlier answer in the same thread, and
 * its answer comment follows the turn. Saves the turn makes wake no agent.
 */
export async function wakeAgent(args: {
  config: MentionsConfig;
  input: WakeInput;
  req: FrogBotRequest;
}): Promise<void> {
  const { config, input, req } = args;
  const chatConfig = req.frogbot.config.chat;
  const answerAgent: AnswerAgent = {
    name: agentName(req, input.agent),
    slug: input.agent,
    status: 'working',
  };

  const fail = async (body: string) => {
    if (input.answer === undefined) return;

    await writeAnswer({
      agent: { ...answerAgent, status: 'failed' },
      body,
      config,
      id: input.answer,
      req,
    });
  };

  const agent = chatAgent(req, input.agent) as AgentInstance | undefined;
  const user = await req.frogbot.findByID({
    collection: input.user.collection,
    depth: 0,
    disableErrors: true,
    id: input.user.id,
    overrideAccess: true,
    req,
  });

  if (!agent || !user || !chatConfig.enabled) {
    await fail(`${answerAgent.name} isn't available.`);

    return;
  }

  const runReq = await req.frogbot.createRequest({
    context: { [MENTIONS_RUN]: true, source: 'mention' },
    ...(input.locale ? { locale: input.locale } : {}),
    user: { ...user, collection: input.user.collection },
  });

  if (!(await canUseAgent({ agent, req: runReq })).allowed) {
    await fail(`${answerAgent.name} isn't available to you.`);

    return;
  }

  const read = (collection: string, id: Id) =>
    req.frogbot
      .findByID({
        collection,
        depth: 0,
        disableErrors: true,
        id,
        ...(input.locale ? { fallbackLocale: 'none', locale: input.locale } : {}),
        overrideAccess: false,
        req: runReq,
      })
      .catch(() => null) as Promise<Doc | null>;

  const record = await read(input.source.relationTo, input.source.value);
  const holder =
    input.comment !== undefined && config.commentsSlug
      ? await read(config.commentsSlug, input.comment)
      : record;

  const message =
    record && holder
      ? wakeMessage({
          chipId: input.chipId,
          place: input.comment !== undefined ? 'the comment' : `the ${input.fieldPath} field`,
          pointer: {
            id: input.source.value,
            label: titleOf(req, input.source.relationTo, record),
            source: input.source.relationTo,
          },
          value: input.comment !== undefined ? holder.body : valueAt(holder, input.fieldPath),
        })
      : undefined;

  if (!message) {
    await fail(`${answerAgent.name} couldn't read what it was asked.`);

    return;
  }

  const continued =
    input.answer !== undefined && config.commentsSlug
      ? await threadChat({
          answer: input.answer,
          chatsSlug: chatConfig.chatsSlug,
          commentsSlug: config.commentsSlug,
          input,
          req,
          runReq,
        })
      : undefined;

  const chatId =
    continued ??
    (
      await req.frogbot.create({
        collection: chatConfig.chatsSlug,
        data: {
          agent: input.agent,
          lastMessageAt: new Date().toISOString(),
          user: user.id,
        },
        depth: 0,
        overrideAccess: true,
        req: runReq,
      })
    ).id;

  const admin = toPayloadRequest(req).payload.config.routes.admin;
  const messageId = randomUUID();
  const started: AnswerAgent = {
    ...answerAgent,
    chat: String(chatId),
    message: messageId,
    link: `${admin === '/' ? '' : admin}/collections/${chatConfig.chatsSlug}/${String(chatId)}`,
  };

  if (input.answer !== undefined) {
    await writeAnswer({ agent: started, config, id: input.answer, req });
  }

  const result = await agent.streamMessage({
    chatId,
    clientTools: {
      approval: true,
      kinds: [
        ...new Set((agent.config.tools ?? []).filter(isClientTool).map((tool) => tool.client.kind)),
      ],
    },
    messages: [{ id: messageId, parts: [{ text: message, type: 'text' }], role: 'user' }],
    req: runReq,
  });

  if ('status' in result) return;

  await result.persistence;

  if (input.answer === undefined || !config.commentsSlug) return;

  const answer = await req.frogbot.findByID({
    collection: config.commentsSlug,
    depth: 0,
    disableErrors: true,
    id: input.answer,
    overrideAccess: true,
    req,
  });

  if (answer) await settleAnswer({ answer, config, req });
}

/** The job that runs an agent chip's chat turn. It never retries: a retry would ask twice. */
export function wakeTask(config: MentionsConfig): Task {
  return {
    slug: WAKE_TASK,
    retries: 0,
    handler: async ({ input, req }) => {
      const wake = input as WakeInput;
      const frogbotReq = req;

      try {
        await wakeAgent({ config, input: wake, req: frogbotReq });
      } catch (error) {
        frogbotReq.frogbot.logger.error(
          { agent: wake.agent, err: error },
          '[plugin-mentions] An agent mention did not run.',
        );

        if (wake.answer !== undefined) {
          await writeAnswer({
            agent: {
              name: agentName(frogbotReq, wake.agent),
              slug: wake.agent,
              status: 'failed',
            },
            body: `${agentName(frogbotReq, wake.agent)} couldn't answer. Open the chat for details.`,
            config,
            id: wake.answer,
            req: frogbotReq,
          });
        }
      }

      return { output: {} };
    },
  } as Task;
}
