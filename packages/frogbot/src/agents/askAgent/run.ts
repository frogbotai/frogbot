import type { UIMessage } from 'ai';
import { generateId, readUIMessageStream } from 'ai';

import { resolveChatContext } from '../../chat/chatContext.js';
import { TOOL_CHANGE_PART, type ToolChangeData } from '../../chat/turn/changes.js';
import { messagesConfig } from '../../chat/turn/messages.js';
import { streamTurn } from '../../chat/turn/streamTurn.js';
import type { DocID } from '../../collections/config/types.js';
import { isFrogBotError } from '../../errors/FrogBotError.js';
import type { ToolCtx, ToolSource } from '../../tools/types.js';
import type { FrogBotRequest } from '../../types/request.js';
import { assertAgentAccess } from '../service.js';
import type { AgentInstance } from '../types.js';
import { askDepthLimit, askParallelLimit, consultChain, parentID } from './chain.js';
import type { AskAgentInput, AskAgentResult } from './tool.js';

const STOPPED = 'Stopped before the agent answered.';
const BUSY =
  'That consult is still answering an earlier ask. Wait for that answer, then follow up.';

const running = new Map<string, number>();

/** Runs one consult. Every failure comes back as `{ error }`, so parallel asks never fail the turn. */
export async function runConsult(input: AskAgentInput, ctx: ToolCtx): Promise<AskAgentResult> {
  const limit = askParallelLimit(ctx.req);
  const { runId } = ctx.agent;
  const count = running.get(runId) ?? 0;

  if (count >= limit) {
    return { error: `At most ${limit} consults run at once. Wait for an answer, then ask again.` };
  }

  running.set(runId, count + 1);

  try {
    return await consult(input, ctx);
  } catch (error) {
    if (ctx.abortSignal?.aborted) return { error: STOPPED, ...chatOf(input) };

    if (isFrogBotError(error, 'turn.in-progress')) return { error: BUSY, ...chatOf(input) };

    if (!isFrogBotError(error)) {
      ctx.req.frogbot.logger.error(
        { err: error, agent: input.agent },
        '[frogbot] ask_agent consult failed.',
      );
    }

    return { error: errorText(error), ...chatOf(input) };
  } finally {
    const left = (running.get(runId) ?? 1) - 1;

    if (left > 0) running.set(runId, left);
    else running.delete(runId);
  }
}

async function consult(input: AskAgentInput, ctx: ToolCtx): Promise<AskAgentResult> {
  const { req } = ctx;
  const caller = req.frogbot.agents[ctx.agent.slug];
  const asks = caller?.config.asks ?? [];
  const target = asks.includes(input.agent) ? req.frogbot.agents[input.agent] : undefined;

  if (!target) {
    return {
      error: `You can't ask agent '${input.agent}'. Use a slug from the ask_agent tool's list.`,
    };
  }

  if (target.config.mode === 'primary') {
    return { error: `Agent '${target.slug}' is mode 'primary': people chat with it directly.` };
  }

  const parentChat = ctx.agent.chatId;

  if (parentChat === undefined) return { error: 'ask_agent needs a chat to consult from.' };

  const chain = await consultChain({ req, chatId: parentChat });

  if (chain.depth >= askDepthLimit(req)) {
    return { error: 'This chat is already as many consults deep as the app allows.' };
  }

  if (chain.agent !== ctx.agent.slug) {
    return { error: `ask_agent runs only in a chat that belongs to agent '${ctx.agent.slug}'.` };
  }

  if (chain.agents.has(target.slug)) {
    return { error: `Agent '${target.slug}' is already in this chain of consults.` };
  }

  if (!ctx.overrideAccess) await assertAgentAccess({ req, agent: target });

  if (input.chatId !== undefined) {
    const refusal = await resumeRefusal({ req, chatId: input.chatId, parentChat, target });

    if (refusal) return { error: refusal };
  }

  ctx.abortSignal?.throwIfAborted();

  const context = await resolveChatContext({
    req,
    agentSlug: target.slug,
    chatId: input.chatId,
    incoming: [consultMessage(input, ctx.agent.slug)],
    tools: target.aiAgent.tools,
    queue: false,
    via: 'code',
    parentChat,
    kind: 'consult',
  });

  if (context.status !== 'ready') return { error: BUSY, chatId: context.chatId };

  const turn = await streamTurn({
    req,
    agent: target,
    claim: context.claim,
    uiMessages: context.uiMessages,
    selection: context.selection,
    clientTools: { kinds: [], approval: false },
    autoApprove: false,
    remember: false,
    overrideAccess: ctx.overrideAccess,
    abortSignal: ctx.abortSignal,
  });

  const errors: string[] = [];
  let reply: UIMessage | undefined;

  for await (const message of readUIMessageStream({
    stream: turn.uiMessageStream,
    onError: (error) => errors.push(error instanceof Error ? error.message : String(error)),
  })) {
    reply = message;
  }

  await turn.persistence;

  const chatId = context.chatId;

  if (ctx.abortSignal?.aborted) return { error: STOPPED, chatId };

  if (errors.length > 0) return { error: errors.join('\n'), chatId };

  const answer = finalText(reply);

  if (!answer) {
    return {
      error: `Agent '${target.slug}' stopped without a final answer. Ask a narrower question, or follow up with this chatId.`,
      chatId,
    };
  }

  return { answer, sources: replySources(reply), chatId };
}

async function resumeRefusal({
  req,
  chatId,
  parentChat,
  target,
}: {
  req: FrogBotRequest;
  chatId: DocID;
  parentChat: DocID;
  target: AgentInstance;
}): Promise<string | undefined> {
  const chat = (await req.frogbot.findByID({
    collection: messagesConfig(req).chatsSlug,
    id: chatId,
    depth: 0,
    disableErrors: true,
    overrideAccess: true,
    req,
  })) as { agent?: string | null; kind?: string | null; parentChat?: DocID | null } | null;

  const parent = parentID(chat?.parentChat);

  if (
    !chat ||
    chat.kind !== 'consult' ||
    chat.agent !== target.slug ||
    parent === undefined ||
    String(parent) !== String(parentChat)
  ) {
    return `Chat '${chatId}' is not a consult with '${target.slug}' from this chat.`;
  }

  return undefined;
}

function consultMessage({ message, context }: AskAgentInput, caller: string): UIMessage {
  return {
    id: generateId(),
    role: 'user',
    parts: [
      { type: 'text', text: message },
      ...(context?.trim()
        ? [{ type: 'text' as const, text: `Context from agent '${caller}':\n${context}` }]
        : []),
    ],
  };
}

function finalText(reply: UIMessage | undefined): string {
  const parts = reply?.parts ?? [];
  const last = [...parts]
    .reverse()
    .findIndex(({ type }) => type !== 'text' && type !== 'reasoning');

  return parts
    .slice(last === -1 ? 0 : parts.length - last)
    .flatMap((part) => (part.type === 'text' && part.text.trim() ? [part.text] : []))
    .join('\n\n');
}

function replySources(reply: UIMessage | undefined): ToolSource[] {
  return (reply?.parts ?? []).flatMap((part) => {
    if (part.type === TOOL_CHANGE_PART) {
      const { collection, id, title, unavailable } = part.data as ToolChangeData;

      return unavailable ? [] : [{ collection, id, title }];
    }

    if (part.type !== 'source-document') return [];

    const frogbot = part.providerMetadata?.frogbot as
      { collection?: unknown; id?: unknown } | undefined;

    if (typeof frogbot?.collection !== 'string') return [];

    if (typeof frogbot.id !== 'string' && typeof frogbot.id !== 'number') return [];

    return [{ collection: frogbot.collection, id: frogbot.id, title: part.title }];
  });
}

function chatOf({ chatId }: AskAgentInput): { chatId?: DocID } {
  return chatId === undefined ? {} : { chatId };
}

function errorText(error: unknown): string {
  if (isFrogBotError(error) && error.code !== 'internal') return error.message;

  return 'The agent failed before it answered.';
}
