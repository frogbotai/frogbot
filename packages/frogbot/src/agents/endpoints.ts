import type { UIMessage } from 'ai';
import { createUIMessageStream, createUIMessageStreamResponse, generateId } from 'ai';
import { z } from 'zod';

import { aiError } from '../ai/aiError.js';
import type { TurnStart } from '../chat/chatContext.js';
import { resolveChatContext } from '../chat/chatContext.js';
import { sendOnce } from '../chat/sendOnce.js';
import { buildTurnEndpoints, replayResponse } from '../chat/turn/endpoints.js';
import { hostTurn, isRunningElsewhere, runsAsJob } from '../chat/turn/hostTurn.js';
import type { TurnMessageDocument } from '../chat/turn/messages.js';
import { messagesConfig } from '../chat/turn/messages.js';
import { steerCreatedAt } from '../chat/turn/queue.js';
import { listPendingCalls } from '../chat/turn/settle.js';
import { findTurnState } from '../chat/turn/state.js';
import type { TurnStream } from '../chat/turn/streamTurn.js';
import { allClientTools } from '../chat/turn/streamTurn.js';
import { describeMessagesError, validateChatMessages } from '../chat/validateMessages.js';
import type { DocID } from '../collections/config/types.js';
import { frogbotError } from '../errors/catalog.js';
import type { FrogBotRequest } from '../types/request.js';
import { formatIssuePath } from '../utilities/formatIssuePath.js';
import { relationID } from '../utilities/relationID.js';
import { agentResult } from './responses.js';
import {
  assertAgentAccess,
  assertAgentSelection,
  assertChattable,
  getAgent,
  getAgentAuthorizations,
  getAgentManifest,
} from './service.js';
import type { AgentModelId, AgentSelection } from './types.js';

const bodySchema = z
  .object({
    prompt: z.string().min(1).optional(),
    messages: z.array(z.unknown()).min(1).optional(),
    chatId: z.union([z.string(), z.number()]).optional(),
    model: z.string().min(1).optional(),
    reasoning: z.string().min(1).optional(),
    delivery: z.enum(['queue', 'steer']).optional(),
    autoApprove: z.boolean().optional(),
    clientNonce: z.string().min(1).max(200).optional(),
  })
  .strict()
  .refine((body) => (body.prompt === undefined) !== (body.messages === undefined), {
    message: 'Body must include either `prompt` (string) or `messages` (array)',
  });

export function buildAgentEndpoints() {
  return [
    {
      path: '/agents/:slug',
      method: 'post' as const,
      handler: async (req: FrogBotRequest) => {
        const slug = req.routeParams?.slug as string | undefined;
        let model: string | undefined;
        try {
          const agent = getAgent({ req, slug });
          await assertAgentAccess({ req, agent });
          assertChattable({ agent });

          const parsed = bodySchema.safeParse(await req.json!().catch(() => undefined));

          if (!parsed.success) throw invalidBody(parsed.error.issues);

          const { chatId, reasoning, delivery, prompt, messages, autoApprove, clientNonce } =
            parsed.data;

          const requested = parsed.data.model;

          let incoming: UIMessage[];

          try {
            incoming = messages
              ? await validateChatMessages(messages, agent.aiAgent.tools)
              : [{ id: generateId(), role: 'user', parts: [{ type: 'text', text: prompt! }] }];
          } catch (error) {
            throw frogbotError('request.invalid', {
              detail:
                describeMessagesError(error, messages ?? []) ??
                '`messages` must be valid UI messages.',
              fields: [{ path: 'messages', message: 'must be valid UI messages' }],
              cause: error,
            });
          }

          const selection: AgentSelection = {
            ...(requested ? { model: requested as AgentModelId } : {}),
            ...(reasoning ? { reasoning } : {}),
          };

          ({ model } = await assertAgentSelection({
            agent,
            config: req.frogbot.config.ai!,
            selection,
            req,
          }));

          const eventStream = acceptsEventStream(req.headers.get('accept'));

          const start = async () => {
            if (messages && chatId === undefined) await assertNewMessages(req, incoming);

            return resolveChatContext({
              req,
              agentSlug: agent.slug,
              chatId,
              incoming,
              selection,
              tools: agent.aiAgent.tools,
              delivery,
              autoApprove,
              clientNonce,
            });
          };

          const send = clientNonce
            ? await sendOnce({ req, agentSlug: agent.slug, chatId, clientNonce, start })
            : { started: await start() };

          if ('sent' in send) return sentResponse({ req, message: send.sent, eventStream });

          const context = send.started;

          if (context.status === 'queued') return queuedResponse({ context, eventStream });

          const wait = req.searchParams?.get('wait') !== 'false';
          const job = await runsAsJob({ agent, req });
          const detached = !wait || (eventStream && agent.config.stopOnDisconnect !== true);

          const unanswered = new AbortController();
          const abortUnanswered = () => unanswered.abort(req.signal?.reason);

          if (detached && req.signal?.aborted) abortUnanswered();
          else if (detached) req.signal?.addEventListener('abort', abortUnanswered, { once: true });

          const disconnect = !job && detached ? unanswered.signal : (req.signal ?? undefined);
          const stopsOnDisconnect = wait && (!job || agent.config.stopOnDisconnect === true);

          const headers = {
            'X-FrogBot-Chat-Id': String(context.chatId),
            'X-FrogBot-Turn-Id': context.claim.attempt,
          };

          let turn: TurnStream;

          try {
            turn = await hostTurn({
              req,
              agent,
              claim: context.claim,
              uiMessages: context.uiMessages,
              strictAttachments: true,
              selection: context.selection,
              clientTools: allClientTools(agent),
              abortSignal: stopsOnDisconnect ? disconnect : undefined,
              detached,
              ...(eventStream || !wait
                ? {}
                : {
                    onError: (error: unknown) => {
                      throw error;
                    },
                  }),
            });
          } catch (error) {
            req.signal?.removeEventListener('abort', abortUnanswered);

            if (!isRunningElsewhere(error)) {
              req.responseHeaders ??= new Headers();
              req.responseHeaders.set('X-FrogBot-Chat-Id', String(context.chatId));
              req.responseHeaders.set('X-FrogBot-Turn-Id', context.claim.attempt);
              throw error;
            }

            if (!wait) return startedResponse({ chatId: context.chatId, headers });

            if (eventStream) return followResponse({ req, chatId: context.chatId, headers });

            return Response.json(
              { status: 'running', chatId: context.chatId, turnId: context.claim.attempt },
              { status: 202, headers },
            );
          }

          req.signal?.removeEventListener('abort', abortUnanswered);

          if (!wait) return startedResponse({ chatId: context.chatId, headers });

          if (eventStream) {
            return createUIMessageStreamResponse({ stream: turn.uiMessageStream, headers });
          }

          await turn.persistence;

          return Response.json(await agentResult({ req, agent, chatId: context.chatId, turn }));
        } catch (error) {
          if (req.signal?.aborted) return new Response(null, { status: 499 });

          throw aiError({ error, model, config: req.frogbot.config.ai }) ?? error;
        }
      },
    },
    ...buildTurnEndpoints(),
    {
      path: '/agents/:slug/authorizations',
      method: 'get' as const,
      handler: async (req: FrogBotRequest) => {
        if (!req.user) throw frogbotError('auth.unauthenticated');

        const agent = getAgent({ req, slug: req.routeParams?.slug as string | undefined });
        await assertAgentAccess({ req, agent });

        return Response.json({ authorizations: await getAgentAuthorizations({ req, agent }) });
      },
    },
    {
      path: '/agents',
      method: 'get' as const,
      handler: async (req: FrogBotRequest) => {
        return Response.json(await getAgentManifest({ req }));
      },
    },
  ];
}

async function followResponse({
  req,
  chatId,
  headers,
}: {
  req: FrogBotRequest;
  chatId: DocID;
  headers: Record<string, string>;
}): Promise<Response> {
  const replay = await replayResponse({ req, chatId, headers });

  if (replay.status !== 204) return replay;

  return createUIMessageStreamResponse({
    stream: createUIMessageStream({ execute: () => {} }),
    headers,
  });
}

function startedResponse({
  chatId,
  headers,
}: {
  chatId: string | number;
  headers: Record<string, string>;
}): Response {
  return Response.json(
    { status: 'started', chatId, turnId: headers['X-FrogBot-Turn-Id'] },
    { status: 202, headers },
  );
}

function invalidBody(issues: z.ZodError['issues']) {
  const fields = issues.map((issue) => ({
    path: formatIssuePath(issue.path),
    message: issue.message,
  }));

  const [first] = fields;

  return frogbotError('request.invalid', {
    detail: first.path ? `\`${first.path}\`: ${first.message}` : first.message,
    fields: fields.filter((field) => field.path),
  });
}

function queuedResponse({
  context,
  eventStream,
}: {
  context: Extract<TurnStart, { status: 'queued' }>;
  eventStream: boolean;
}): Response {
  const headers = { 'X-FrogBot-Chat-Id': String(context.chatId) };
  const data = { messageId: context.messageId, delivery: context.delivery };

  if (!eventStream) {
    return Response.json(
      { status: 'queued', chatId: context.chatId, ...data },
      { status: 202, headers },
    );
  }

  return createUIMessageStreamResponse({
    stream: createUIMessageStream({
      execute: ({ writer }) => {
        writer.write({ type: 'data-queued', data, transient: true });
      },
    }),
    headers,
  });
}

async function assertNewMessages(req: FrogBotRequest, incoming: UIMessage[]) {
  const ids = incoming.map(({ id }) => id);
  if (!ids.length) return;

  const { docs } = await req.frogbot.find({
    collection: messagesConfig(req).messagesSlug,
    where: { id: { in: ids } },
    select: { id: true },
    limit: 1,
    pagination: false,
    depth: 0,
    req,
    overrideAccess: true,
  });

  if (docs.length || new Set(ids).size !== ids.length) {
    throw frogbotError('request.invalid', {
      detail: 'Use a new message ID for each message in a new chat.',
      hint: 'To retry a send, keep its original clientNonce. To edit a message, include its chatId.',
    });
  }
}

async function sentResponse({
  req,
  message,
  eventStream,
}: {
  req: FrogBotRequest;
  message: TurnMessageDocument;
  eventStream: boolean;
}): Promise<Response> {
  const chatId = relationID(message.chat)!;
  const headers = { 'X-FrogBot-Chat-Id': String(chatId) };

  if (message.status === 'queued') {
    return queuedResponse({
      context: {
        status: 'queued',
        chatId,
        messageId: message.id,
        delivery: message.delivery ?? 'queue',
      },
      eventStream,
    });
  }

  const { messagesSlug } = messagesConfig(req);

  const state = await findTurnState({ req, chatId });
  const [found] = (
    await req.frogbot.find({
      collection: messagesSlug,
      where: {
        and: [
          { chat: { equals: chatId } },
          { role: { equals: 'assistant' } },
          { createdAt: { greater_than: message.createdAt } },
        ],
      },
      sort: 'createdAt',
      limit: 1,
      depth: 0,
      req,
      overrideAccess: true,
    })
  ).docs as Array<{ id: string | number; text?: string | null; createdAt: string }>;

  const sentBetween = async (after: string, before?: string) =>
    (
      await req.frogbot.find({
        collection: messagesSlug,
        where: {
          and: [
            { chat: { equals: chatId } },
            { role: { equals: 'user' } },
            { status: { not_equals: 'queued' } },
            { createdAt: { greater_than: after } },
            ...(before ? [{ createdAt: { less_than: before } }] : []),
          ],
        },
        limit: 1,
        depth: 0,
        req,
        overrideAccess: true,
      })
    ).totalDocs;

  const superseded =
    (await sentBetween(message.createdAt, found && steerCreatedAt(found.createdAt))) > 0;

  const reply = superseded ? undefined : found;
  const latest = !superseded && (!reply || (await sentBetween(reply.createdAt)) === 0);

  if (latest && !reply && state === 'idle') {
    req.responseHeaders ??= new Headers();
    req.responseHeaders.set('X-FrogBot-Chat-Id', String(chatId));
    throw frogbotError('turn.not-running', {
      detail: 'Your message was saved, but the turn ended without a reply.',
      hint: 'Check the chat for any work already done before you send again.',
      data: { chatId },
    });
  }

  if (eventStream) {
    const replay = latest ? await replayResponse({ req, chatId, headers }) : undefined;

    if (replay && replay.status !== 204) return replay;

    return createUIMessageStreamResponse({
      stream: createUIMessageStream({ execute: () => {} }),
      headers,
    });
  }

  if (latest && state === 'running') {
    return Response.json({ status: 'running', chatId }, { status: 202, headers });
  }

  const pending = latest ? await listPendingCalls({ req, chatId }) : [];

  return Response.json(
    {
      status: pending.length > 0 ? 'awaiting-input' : 'completed',
      text: reply?.text ?? '',
      chatId,
      ...(pending.length > 0 ? { pending } : {}),
    },
    { headers },
  );
}

function acceptsEventStream(accept: string | null): boolean {
  return (
    accept?.split(',').some((value) => value.trim().split(';', 1)[0] === 'text/event-stream') ??
    false
  );
}
