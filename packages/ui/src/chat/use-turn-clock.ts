'use client';

import {
  isToolUIPart,
  lastAssistantMessageIsCompleteWithApprovalResponses,
  lastAssistantMessageIsCompleteWithToolCalls,
  type UIMessage,
} from 'ai';
import { useLayoutEffect, useMemo, useState } from 'react';

/** How long the current turn has run, for the counter in the working row. */
export interface TurnClock {
  /** When the turn started, in `Date.now()` milliseconds. */
  startedAt: number;
  /** Time the turn spent waiting on the user, in milliseconds. */
  pausedMs: number;
  /** Thinking or answer text is showing, so the counter is out of sight; its time still counts. */
  hidden: boolean;
}

export interface TurnClockState {
  startedAt: number;
  pausedMs: number;
  pausedAt?: number;
  reply?: string;
  turn?: string;
}

export interface TurnClockInput {
  /** A reply is being requested or streamed. */
  pending: boolean;
  /** The turn waits on the user: a tool approval or a client tool's input. */
  waiting: boolean;
  /** Every tool call has its answer or output, and the reply is about to be requested again. */
  resuming: boolean;
  /** The id of the latest user message; a new one starts a new turn. */
  turn: string | undefined;
  /** The id of the last message when it is the reply; only that reply can resume a paused turn. */
  reply: string | undefined;
}

/**
 * The clock after a change: it starts when a turn starts, pauses while the turn waits on the
 * user or on the resend after a client tool, continues from where it stopped when the same reply
 * resumes, and ends when the turn does.
 * A request that drops the paused reply, such as an edit or a retry, starts a new turn.
 */
export function nextTurnClock(
  state: TurnClockState | undefined,
  { pending, waiting, resuming, turn, reply }: TurnClockInput,
  now: number,
): TurnClockState | undefined {
  if (pending) {
    const resumed = state?.reply !== undefined;

    if (
      !state ||
      state.turn !== turn ||
      (state.pausedAt !== undefined && reply !== state.reply) ||
      (resumed && reply === undefined)
    ) {
      return { startedAt: now, pausedMs: 0, turn };
    }

    if (state.pausedAt === undefined) return state;

    return {
      startedAt: state.startedAt,
      pausedMs: state.pausedMs + now - state.pausedAt,
      reply: state.reply,
      turn,
    };
  }

  if (!state || !(waiting || resuming)) return undefined;

  return state.pausedAt === undefined ? { ...state, pausedAt: now, reply } : state;
}

/**
 * Whether the counter is out of sight, from the last tool, reasoning or text part of the turn's
 * reply: shown before any such part and on a tool call, hidden while reasoning streams and once
 * answer text has started.
 */
export function turnClockHidden(message: UIMessage | undefined) {
  const last =
    message?.role === 'assistant'
      ? message.parts
          .filter((part) => isToolUIPart(part) || part.type === 'reasoning' || part.type === 'text')
          .at(-1)
      : undefined;

  if (!last || isToolUIPart(last)) return false;

  return last.type === 'text' || (last.type === 'reasoning' && last.state === 'streaming');
}

/** The turn clock `Chat` hands to the working row; `undefined` when no turn is running. */
export function useTurnClock({
  messages,
  pending,
  waiting,
}: {
  messages: UIMessage[];
  pending: boolean;
  waiting: boolean;
}): TurnClock | undefined {
  const [state, setState] = useState<TurnClockState>();
  const last = messages.at(-1);
  const turn = messages.filter(({ role }) => role === 'user').at(-1)?.id;
  const resuming =
    !pending &&
    last?.role === 'assistant' &&
    (lastAssistantMessageIsCompleteWithApprovalResponses({ messages }) ||
      lastAssistantMessageIsCompleteWithToolCalls({ messages }));

  const reply = last?.role === 'assistant' ? last.id : undefined;
  const hidden = turnClockHidden(last);

  useLayoutEffect(() => {
    setState((current) =>
      nextTurnClock(current, { pending, waiting, resuming, turn, reply }, Date.now()),
    );
  }, [pending, reply, resuming, turn, waiting]);

  return useMemo(
    () =>
      state && pending
        ? { startedAt: state.startedAt, pausedMs: state.pausedMs, hidden }
        : undefined,
    [hidden, pending, state],
  );
}
