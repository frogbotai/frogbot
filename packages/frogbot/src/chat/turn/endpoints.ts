import type { UIMessage } from 'ai';
import { createUIMessageStreamResponse } from 'ai';
import { z } from 'zod';

import { agentResult } from '../../agents/responses.js';
import { assertAgentAccess, assertChattable, getAgent } from '../../agents/service.js';
import type { AgentInstance } from '../../agents/types.js';
import type { DocID } from '../../collections/config/types.js';
import type { Endpoint } from '../../endpoints/types.js';
import { frogbotError } from '../../errors/catalog.js';
import type { FrogBotRequest } from '../../types/request.js';
import { relationID } from '../../utilities/relationID.js';
import { findChat, findWritableChat } from '../findChat.js';
import { validateChatMessages } from '../validateMessages.js';
import { actorFromRequest, canRunLater } from './actor.js';
import { continueTurn } from './continueTurn.js';
import { findTurnReplay, replayTurnEvents } from './events.js';
import { runningElsewhere } from './hostTurn.js';
import type { TurnMessageDocument } from './messages.js';
import { findMessage } from './messages.js';
import {
  countHeldThreadResults,
  discardQueuedMessage,
  isSameActor,
  resumeThreadResults,
  updateQueuedMessage,
} from './queue.js';
import { listPendingCalls, settleClientToolCall } from './settle.js';
import { findTurnState, requestStop } from './state.js';
import { allClientTools } from './streamTurn.js';
import { DEFAULT_MAX_WAKES } from './threadWakes.js';

const settleSchema = z.union([
  z.object({ toolCallId: z.string().min(1), output: z.unknown() }).strict(),
  z.object({ toolCallId: z.string().min(1), dismissed: z.literal(true) }).strict(),
  z
    .object({
      toolCallId: z.string().min(1),
      approved: z.boolean(),
      reason: z.string().max(10_000).optional(),
    })
    .strict(),
]);

const stopSchema = z.object({ turnId: z.string().min(1) }).strict();

const queuedMessageSchema = z
  .object({
    parts: z.array(z.unknown()).min(1).optional(),
    delivery: z.enum(['queue', 'steer']).optional(),
  })
  .strict();

type ChatRoute = {
  agent: AgentInstance;
  chatId: DocID;
};

export function buildTurnEndpoints(): Endpoint[] {
  return [
    {
      path: '/agents/:slug/chats/:chatId/pending',
      method: 'get',
      handler: async (req: FrogBotRequest) => {
        const { agent, chatId } = await resolveChatRoute(req);

        return Response.json({
          chatId,
          state: await findTurnState({ req, chatId }),
          pending: await listPendingCalls({ req, chatId }),
          ...(agent.config.coordinator
            ? {
                heldThreadResults: await countHeldThreadResults({
                  req,
                  chatId,
                  maxWakes: agent.config.coordinator.maxWakes ?? DEFAULT_MAX_WAKES,
                }),
              }
            : {}),
        });
      },
    },
    {
      path: '/agents/:slug/chats/:chatId/stream',
      method: 'get',
      handler: async (req: FrogBotRequest) => {
        const { chatId } = await resolveChatRoute(req);

        return replayResponse({ req, chatId });
      },
    },
    {
      path: '/agents/:slug/chats/:chatId/settle',
      method: 'post',
      handler: async (req: FrogBotRequest) => {
        const { agent, chatId } = await resolveChatRoute(req);
        const body = settleSchema.safeParse(await req.json?.().catch(() => null));

        if (!body.success) {
          throw frogbotError(
            'request.invalid',
            'Body must include `toolCallId` and one of `output`, `dismissed: true` or `approved`.',
          );
        }

        const { toolCallId, ...outcome } = body.data;
        const endsTurn = 'dismissed' in outcome || ('approved' in outcome && !outcome.approved);

        if (!endsTurn) assertChattable({ agent });

        const settlement = await settleClientToolCall({ req, chatId, toolCallId, outcome });

        if (settlement.status === 'already-settled') {
          throw frogbotError('turn.already-settled', {
            detail: 'This call has already been settled.',
            data: { settlement },
          });
        }

        if ('dismissed' in outcome) {
          return Response.json({ status: 'dismissed', chatId, settlement });
        }

        if (settlement.part.state === 'output-denied') {
          return Response.json({ status: 'denied', chatId, settlement });
        }

        if (!settlement.allSettled) {
          return Response.json({
            status: 'awaiting-input',
            chatId,
            settlement,
            pending: await listPendingCalls({ req, chatId }),
          });
        }

        const turn = await continueTurn({
          req,
          chatId,
          agentSlug: agent.slug,
          clientTools: allClientTools(agent),
          ...(agent.config.stopOnDisconnect ? { abortSignal: req.signal ?? undefined } : {}),
        }).catch((error: unknown) => {
          const running = runningElsewhere(error);

          if (running) return running;

          throw error;
        });

        if (!('persistence' in turn)) {
          return turn.status === 'running'
            ? Response.json(
                { status: turn.status, chatId, turnId: turn.turnId, settlement },
                { status: 202 },
              )
            : Response.json({ status: turn.status, chatId, settlement });
        }

        await turn.persistence;

        return Response.json({
          settlement,
          ...(await agentResult({ req, agent, chatId, turn: { result: turn } })),
        });
      },
    },
    {
      path: '/agents/:slug/chats/:chatId/stop',
      method: 'post',
      handler: async (req: FrogBotRequest) => {
        const { chatId } = await resolveChatRoute(req, { write: true });
        const body = stopSchema.safeParse(await req.json?.().catch(() => null));

        if (!body.success) {
          throw frogbotError('request.invalid', 'Body must include the `turnId` to stop.');
        }

        const result = await requestStop({ req, chatId, turnId: body.data.turnId });

        if (!result.stopped) {
          throw frogbotError('turn.not-running', {
            detail: 'That turn is no longer running.',
            data: { currentTurnId: result.currentTurnId },
          });
        }

        return Response.json(
          { status: 'stopping', chatId, turnId: body.data.turnId },
          { status: 202 },
        );
      },
    },
    {
      path: '/agents/:slug/chats/:chatId/threads/resume',
      method: 'post',
      handler: async (req: FrogBotRequest) => {
        const { agent, chatId } = await resolveChatRoute(req, { write: true });

        if (!agent.config.coordinator) {
          throw frogbotError('route.not-found', 'This agent has no `coordinator`.');
        }

        if (!(await resumeThreadResults({ req, chatId }))) {
          throw frogbotError('turn.in-progress', {
            detail: 'This chat is running a turn or waiting on a person.',
            hint: 'Resume once the chat is idle. Results that arrive meanwhile wait for it.',
          });
        }

        return Response.json({ status: 'resumed', chatId }, { status: 202 });
      },
    },
    {
      path: '/agents/:slug/chats/:chatId/messages/:messageId',
      method: 'patch',
      handler: async (req: FrogBotRequest) => {
        const { agent, chatId } = await resolveChatRoute(req, { turn: true });
        const body = queuedMessageSchema.safeParse(await req.json?.().catch(() => null));

        if (!body.success || (!body.data.parts && !body.data.delivery)) {
          throw frogbotError('request.invalid', 'Body must include `parts` or `delivery`.');
        }

        const message = await findQueuedMessage({ req, chatId });

        const parts = body.data.parts
          ? await validateParts({ agent, message, parts: body.data.parts })
          : undefined;

        if (!(await updateQueuedMessage({ req, message, parts, delivery: body.data.delivery }))) {
          throw frogbotError('turn.not-queued', 'This message is no longer queued.');
        }

        return Response.json({ message: await findMessage({ req, id: message.id }) });
      },
    },
    {
      path: '/agents/:slug/chats/:chatId/messages/:messageId',
      method: 'delete',
      handler: async (req: FrogBotRequest) => {
        const { chatId } = await resolveChatRoute(req);
        const message = await findQueuedMessage({ req, chatId });

        if (!(await discardQueuedMessage({ req, message }))) {
          throw frogbotError('turn.not-queued', 'This message is no longer queued.');
        }

        return new Response(null, { status: 204 });
      },
    },
  ];
}

/**
 * The reply in progress in `chatId`, from its first chunk and then live, as an event stream; or
 * 204 when no reply is in progress. The caller has already checked chat access.
 */
export async function replayResponse({
  req,
  chatId,
  headers,
}: {
  req: FrogBotRequest;
  chatId: DocID;
  headers?: Record<string, string>;
}): Promise<Response> {
  const reader = await req.frogbot.createRequest({});
  const replay =
    (await findTurnState({ req: reader, chatId })) === 'running'
      ? await findTurnReplay({ req: reader, chatId })
      : undefined;

  if (!replay) return new Response(null, { status: 204 });

  return createUIMessageStreamResponse({
    stream: replayTurnEvents({ req: reader, chatId, replay }),
    headers: { ...headers, 'X-FrogBot-Turn-Id': replay.turnId },
  });
}

async function resolveChatRoute(
  req: FrogBotRequest,
  { turn = false, write = false }: { turn?: boolean; write?: boolean } = {},
): Promise<ChatRoute> {
  const agent = getAgent({ req, slug: req.routeParams?.slug as string | undefined });

  await assertAgentAccess({ req, agent });

  if (turn) assertChattable({ agent });

  const chat = await (write ? findWritableChat : findChat)({
    req,
    agentSlug: agent.slug,
    chatId: req.routeParams?.chatId as DocID,
  });

  return { agent, chatId: chat.id };
}

async function findQueuedMessage({
  req,
  chatId,
}: {
  req: FrogBotRequest;
  chatId: DocID;
}): Promise<TurnMessageDocument> {
  const message = await findMessage({ req, id: String(req.routeParams?.messageId ?? '') });
  const chat = relationID(message?.chat);

  if (!message || String(chat) !== String(chatId)) {
    throw frogbotError('turn.not-found', 'Message not found.');
  }

  if (!canRunLater(req)) {
    throw frogbotError('turn.forbidden', {
      detail: "An API key or a custom sign-in can't change a queued message.",
      hint: 'Its author can edit or remove it from their own session.',
    });
  }

  if (!isSameActor(message.author, actorFromRequest(req))) {
    throw frogbotError('turn.forbidden', 'Only the author can change a queued message.');
  }

  if (message.status !== 'queued') {
    throw frogbotError('turn.not-queued', 'This message is no longer queued.');
  }

  return message;
}

async function validateParts({
  agent,
  message,
  parts,
}: {
  agent: AgentInstance;
  message: TurnMessageDocument;
  parts: unknown[];
}): Promise<UIMessage['parts']> {
  const [validated] = await validateChatMessages(
    [{ id: message.id, role: 'user', parts }],
    agent.aiAgent.tools,
  );

  return validated.parts;
}
