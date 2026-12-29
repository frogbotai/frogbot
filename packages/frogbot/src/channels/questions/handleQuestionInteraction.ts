import type { Author, Thread } from 'chat';
import { NotFound } from 'payload';

import { canUseAgent, isAgentAccessDenial } from '../../agents/service.js';
import { actorFromRequest } from '../../chat/turn/actor.js';
import type { ToolPart } from '../../chat/turn/messages.js';
import { settleClientToolCall } from '../../chat/turn/settle.js';
import type { TurnActor } from '../../chat/turn/types.js';
import { isFrogBotError } from '../../errors/isFrogBotError.js';
import type { FrogBot } from '../../frogbot.js';
import type { QuestionOutput } from '../../tools/question.js';
import { createChannelThreadAccess } from '../conversation.js';
import type { ChannelRequest } from '../createChannelRequest.js';
import { createChannelRequest, createInternalChannelRequest } from '../createChannelRequest.js';
import { deserializeThread } from '../deserializeThread.js';
import { queueChannelTask } from '../queueChannelTask.js';
import type { ChannelConversationBinding, ChannelQuestionsBinding } from '../types.js';
import { approvalAnswer, approvalOutcome } from './approvalQuestion.js';
import { applyQuestionChange, toQuestionRecord } from './questionRecord.js';
import { renderPendingQuestions } from './renderPendingQuestions.js';
import type {
  QuestionChange,
  QuestionInteraction,
  QuestionOutcome,
  QuestionParseResult,
  StoredQuestion,
} from './types.js';

export const PENDING_QUESTION_REASON =
  'The next question is still posting — try again in a moment.';

export type AuthorizedChannelRequest = ChannelRequest & { allowed: boolean };

type SettledAnswer = { allSettled: boolean; question: StoredQuestion };

type Notify = (
  name: 'denied' | 'rejected' | 'stale',
  question: StoredQuestion,
  channel: ChannelRequest,
  extra?: object,
) => Promise<void>;

/**
 * Answers the question an interaction belongs to and continues the chat. `false` when it belongs
 * to none, so a message starts a normal turn.
 */
export async function handleQuestionInteraction({
  author,
  binding,
  candidates,
  frogbot,
  interaction,
  request,
  target,
}: {
  author: Author;
  binding: ChannelConversationBinding;
  candidates: StoredQuestion[];
  frogbot: FrogBot;
  interaction: QuestionInteraction;
  request?: AuthorizedChannelRequest;
  target?: string;
}): Promise<boolean> {
  const questions = binding.questions;

  if (!questions || candidates.length === 0) return false;

  const match = findMatch({ binding, candidates, frogbot, interaction, questions, target });

  if (!match) return false;

  const thread = deserializeThread({ binding, thread: match.thread });

  const notify: Notify = async (name, question, channel, extra = {}) => {
    const hook = questions.hooks[name] as ((args: object) => Promise<void>) | undefined;

    try {
      await hook?.({
        ...hookArgs({ channel, question, thread }),
        interaction,
        ...extra,
      });
    } catch (error) {
      logHookFailure({ binding, error, frogbot, name, question });
    }
  };

  if (match.settled || isStaleClick({ question: match, target })) {
    await notify('stale', match, await createInternalChannelRequest({ binding, frogbot }));

    return true;
  }

  const channel = request ?? (await authorize({ author, binding, frogbot, thread }));

  if (!channel.allowed) {
    await notify('denied', match, channel);

    return true;
  }

  const reference = { chatId: match.chatId, toolCallId: match.call.toolCallId };

  const settled = await questions.store.lock(reference, async () => {
    const current = await questions.store.find(reference);

    if (!current) return;

    if (current.settled || isStaleClick({ question: current, target })) {
      return notify('stale', current, channel);
    }

    if (current.pending === 'update') {
      await queueUpdate({ binding, frogbot, question: current });

      return notify('rejected', current, channel, { reason: PENDING_QUESTION_REASON });
    }

    const result = parse({ binding, frogbot, interaction, question: current, questions });

    if (result.kind === 'ignore') return;

    if (result.kind === 'stale') return notify('stale', current, channel);

    if (result.kind === 'rejected') {
      return notify('rejected', current, channel, { reason: result.reason });
    }

    if (result.kind === 'partial') {
      return advance({ binding, channel, frogbot, interaction, question: current, result, thread });
    }

    return settleAnswer({ binding, channel, frogbot, notify, question: current, result, thread });
  });

  if (settled) await followUp({ author, binding, frogbot, thread, ...settled });

  return true;
}

async function settleAnswer({
  binding,
  channel,
  frogbot,
  notify,
  question,
  result,
  thread,
}: {
  binding: ChannelConversationBinding;
  channel: ChannelRequest;
  frogbot: FrogBot;
  notify: Notify;
  question: StoredQuestion;
  result: Extract<QuestionParseResult, { kind: 'answer' | 'dismiss' }>;
  thread: Thread;
}): Promise<SettledAnswer | undefined> {
  const outcome: QuestionOutcome =
    result.kind === 'answer' ? { output: result.output } : { dismissed: true };

  const actor = channelActor({ binding, req: channel.req });
  let settlement;

  try {
    settlement = await settleClientToolCall({
      req: channel.req,
      chatId: question.chatId,
      toolCallId: question.call.toolCallId,
      outcome: question.call.approval ? approvalOutcome(outcome) : outcome,
      actor,
      channelAccess: createChannelThreadAccess({
        binding,
        chatId: question.chatId,
        req: channel.req,
        thread,
      }),
    });
  } catch (error) {
    const failure = settleFailure(error);

    if (failure.kind === 'stale') {
      await binding.questions!.store.settle({ question });
      await notify('stale', question, channel);
    } else if (failure.kind === 'denied') {
      await notify('denied', question, channel);
    } else {
      await notify('rejected', question, channel, { reason: failure.reason });
    }

    return undefined;
  }

  const save = { binding, channel, frogbot, question, thread };

  if (settlement.status === 'already-settled') {
    const settled = await saveSettled({
      ...save,
      actor: null,
      outcome: outcomeFromPart(settlement.part, question.call.approval !== undefined),
    });

    await notify('stale', settled, channel);

    return undefined;
  }

  const settled = await saveSettled({ ...save, actor, outcome });
  const dismissed = 'dismissed' in outcome || settlement.part.state === 'output-denied';

  return dismissed ? undefined : { allSettled: settlement.allSettled, question: settled };
}

async function saveSettled({
  actor,
  binding,
  channel,
  frogbot,
  outcome,
  question,
  thread,
}: {
  actor: TurnActor | null;
  binding: ChannelConversationBinding;
  channel: ChannelRequest;
  frogbot: FrogBot;
  outcome: QuestionOutcome;
  question: StoredQuestion;
  thread: Thread;
}): Promise<StoredQuestion> {
  const { hooks, store } = binding.questions!;
  let change: QuestionChange | void = undefined;

  try {
    change = await hooks.settled({ ...hookArgs({ channel, question, thread }), actor, outcome });
  } catch (error) {
    logHookFailure({ binding, error, frogbot, name: 'settled', question });
  }

  const settled = applyQuestionChange({ change, question });

  await store.settle({ question: settled });

  return settled;
}

async function followUp({
  allSettled,
  author,
  binding,
  frogbot,
  question,
  thread,
}: SettledAnswer & {
  author: Author;
  binding: ChannelConversationBinding;
  frogbot: FrogBot;
  thread: Thread;
}): Promise<void> {
  if (!allSettled) {
    await renderPendingQuestions({ binding, chatId: question.chatId, frogbot, thread });

    return;
  }

  await queueChannelTask({
    binding,
    frogbot,
    task: {
      kind: 'continue',
      chatId: question.chatId,
      responder: author,
      thread: question.thread,
    },
  });
}

async function advance({
  binding,
  channel,
  frogbot,
  interaction,
  question,
  result,
  thread,
}: {
  binding: ChannelConversationBinding;
  channel: ChannelRequest;
  frogbot: FrogBot;
  interaction: QuestionInteraction;
  question: StoredQuestion;
  result: Extract<QuestionParseResult, { kind: 'partial' }>;
  thread: Thread;
}): Promise<void> {
  const { hooks, store } = binding.questions!;

  const staged: StoredQuestion = {
    ...question,
    revision: question.revision + 1,
    ...(result.state === undefined ? {} : { state: result.state }),
    ...(hooks.updated ? { pending: 'update' as const } : {}),
  };

  const saved = await store.change({ expected: question.revision, question: staged });

  if (!saved || !hooks.updated) return;

  try {
    const change = await hooks.updated({
      ...hookArgs({ channel, question: staged, thread }),
      interaction,
    });

    await store.change({
      expected: staged.revision,
      question: applyQuestionChange({ change, question: staged }),
    });
  } catch (error) {
    logHookFailure({ binding, error, frogbot, name: 'updated', question: staged });

    await queueUpdate({ binding, frogbot, question: staged });
  }
}

function queueUpdate({
  binding,
  frogbot,
  question,
}: {
  binding: ChannelConversationBinding;
  frogbot: FrogBot;
  question: StoredQuestion;
}): Promise<void> {
  return queueChannelTask({
    binding,
    frogbot,
    task: {
      kind: 'update',
      chatId: question.chatId,
      toolCallId: question.call.toolCallId,
      revision: question.revision,
      thread: question.thread,
    },
  });
}

function hookArgs({
  channel,
  question,
  thread,
}: {
  channel: ChannelRequest;
  question: StoredQuestion;
  thread: Thread;
}) {
  return {
    call: question.call,
    client: channel.client,
    question: toQuestionRecord(question),
    req: channel.req,
    thread,
  };
}

function isStaleClick({ question, target }: { question: StoredQuestion; target?: string }) {
  return target !== undefined && question.messages.at(-1)?.id !== target;
}

function findMatch({
  binding,
  candidates,
  frogbot,
  interaction,
  questions,
  target,
}: {
  binding: ChannelConversationBinding;
  candidates: StoredQuestion[];
  frogbot: FrogBot;
  interaction: QuestionInteraction;
  questions: ChannelQuestionsBinding;
  target?: string;
}): StoredQuestion | undefined {
  const current = candidates.find(
    (question) =>
      !isStaleClick({ question, target }) &&
      parse({ binding, frogbot, interaction, question, questions }).kind !== 'ignore',
  );

  return current ?? candidates.find((question) => isStaleClick({ question, target }));
}

function parse({
  binding,
  frogbot,
  interaction,
  question,
  questions,
}: {
  binding: ChannelConversationBinding;
  frogbot: FrogBot;
  interaction: QuestionInteraction;
  question: StoredQuestion;
  questions: ChannelQuestionsBinding;
}): QuestionParseResult {
  try {
    return questions.hooks.parse({
      call: question.call,
      interaction,
      question: toQuestionRecord(question),
      settled: question.settled !== undefined,
    });
  } catch (error) {
    frogbot.logger.error(
      { err: error, piece: binding.instance.slug, toolCallId: question.call.toolCallId },
      '[frogbot] Channel question parse failed; the interaction was ignored.',
    );

    return { kind: 'ignore' };
  }
}

function logHookFailure({
  binding,
  error,
  frogbot,
  name,
  question,
}: {
  binding: ChannelConversationBinding;
  error: unknown;
  frogbot: FrogBot;
  name: string;
  question: StoredQuestion;
}): void {
  frogbot.logger.error(
    { err: error, piece: binding.instance.slug, toolCallId: question.call.toolCallId },
    `[frogbot] Channel question '${name}' hook failed.`,
  );
}

async function authorize({
  author,
  binding,
  frogbot,
  thread,
}: {
  author: Author;
  binding: ChannelConversationBinding;
  frogbot: FrogBot;
  thread: { id: string };
}): Promise<AuthorizedChannelRequest> {
  const channel = await createChannelRequest({ author, binding, frogbot, thread });

  const access = await canUseAgent({ req: channel.req, agent: binding.agent });

  if (!access.allowed) {
    frogbot.logger.info(
      { agent: binding.agent.slug, piece: binding.instance.slug, author: author.userId },
      access.denied === 'access'
        ? '[frogbot] Channel question answer denied by agent access.'
        : '[frogbot] Channel question answer denied by model access.',
    );
  }

  return { ...channel, allowed: access.allowed };
}

function channelActor({
  binding,
  req,
}: {
  binding: ChannelConversationBinding;
  req: ChannelRequest['req'];
}): TurnActor {
  const actor = actorFromRequest(req);

  return actor.channel
    ? { ...actor, channel: { ...actor.channel, account: binding.instance.slug } }
    : actor;
}

function settleFailure(
  error: unknown,
): { kind: 'denied' } | { kind: 'stale' } | { kind: 'rejected'; reason: string } {
  if (error instanceof NotFound) return { kind: 'denied' };

  if (isAgentAccessDenial(error)) return { kind: 'denied' };

  if (!isFrogBotError(error)) throw error;

  if (error.code === 'turn.forbidden' || error.code === 'turn.channel-chat') {
    return { kind: 'denied' };
  }

  if (error.code === 'turn.call-not-found' || error.code === 'turn.not-awaiting') {
    return { kind: 'stale' };
  }

  if (error.code === 'turn.invalid-output') return { kind: 'rejected', reason: error.message };

  throw error;
}

function outcomeFromPart(part: ToolPart, approval: boolean): QuestionOutcome {
  if (approval && part.approval?.approved !== undefined) {
    return {
      output: approvalAnswer({ approved: part.approval.approved, reason: part.approval.reason }),
    };
  }

  return part.state === 'output-available'
    ? { output: part.output as QuestionOutput }
    : { dismissed: true };
}
