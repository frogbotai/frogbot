import type { UIMessage, UIMessageChunk } from 'ai';
import { generateId, getToolName, readUIMessageStream } from 'ai';

import type { StartedCall } from '../../agents/tools.js';
import { INTERRUPTED_TOOL_ERROR, isToolPart, type ToolPart } from './messages.js';

export type ResumeMessageProps = {
  /** The reply as stored: every step that finished before the turn was cut off. */
  message: UIMessage | undefined;
  messageId: string;
  /** The reply's log, every chunk in order. */
  chunks: readonly UIMessageChunk[];
  /** The calls the turn recorded before running them. The log can lack one. */
  started?: readonly StartedCall[];
  /** How the turn treats a tool: `client` waits for a person, `resumable` runs again. */
  toolKind: (toolName: string) => 'client' | 'resumable' | 'server';
  /** Every cut-off call reads as interrupted, even a resumable one. */
  interruptAll?: boolean;
};

export type ResumedMessage = {
  /** The reply to save before the turn goes on, or `undefined` when nothing of it is kept. */
  message: UIMessage | undefined;
  /** Whether the cut-off step stays: it started a tool call, which may have run. */
  keepsCut: boolean;
  /** The chunks to add to the log so a replay shows the reply as saved. */
  repairs: UIMessageChunk[];
  /** Whether the log stopped before the stored reply did, so a replay of it would be wrong. */
  logBehind: boolean;
};

/**
 * The reply a cut-off job turn resumes from. Steps the log shows finished but the stored reply
 * lacks, because the turn was cut off while saving them, are rebuilt from the log whole. A step cut
 * off before it called a tool is dropped, so the model call runs again. One that called a tool is
 * rebuilt from the log and kept, because the call may have run: a resumable call is approved to run
 * again with the same `toolCallId`, any other unfinished call reads as interrupted, and the step is
 * closed. A call that `started` but that neither the log nor the stored reply has joins that step.
 */
export async function resumeMessage({
  message,
  messageId,
  chunks,
  started = [],
  toolKind,
  interruptAll = false,
}: ResumeMessageProps): Promise<ResumedMessage> {
  const base: UIMessage = message ?? { id: messageId, role: 'assistant', parts: [] };
  const lastFinish = lastIndexOf(chunks, 'finish-step');
  const saved = savedSteps(base);
  const logBehind = saved > chunks.filter(({ type }) => type === 'finish-step').length;
  const unsaved = unsavedSteps({ chunks, lastFinish, saved });
  const cut = logBehind ? [] : chunks.slice(lastFinish + 1);
  const lost = lostCalls({ base, chunks, started });
  const keepsCut = lost.length > 0 || cut.some(({ type }) => type === 'tool-input-available');
  const closing = keepsCut
    ? [
        ...closeOpenParts(cut),
        ...(cut.some(({ type }) => type === 'start-step') ? [] : [{ type: 'start-step' as const }]),
        ...lost,
      ]
    : [];

  const kept = [...unsaved, ...(keepsCut ? [...cut, ...closing] : [])];
  const rebuilt = await applyChunks(base, kept);

  const calls = rebuilt.parts.filter(isToolPart).filter((part) => part.providerExecuted !== true);
  const waits = calls.some(
    (part) => part.state === 'input-available' && toolKind(getToolName(part)) === 'client',
  );

  const repairs = calls.flatMap((part) =>
    repairCall({ part, kind: toolKind(getToolName(part)), rerun: !interruptAll && !waits }),
  );

  if (keepsCut) repairs.push({ type: 'finish-step' });

  return {
    message:
      message || kept.length > 0 ? await applyChunks(base, [...kept, ...repairs]) : undefined,
    keepsCut,
    repairs: [...closing, ...repairs],
    logBehind,
  };
}

function lostCalls({
  base,
  chunks,
  started,
}: {
  base: UIMessage;
  chunks: readonly UIMessageChunk[];
  started: readonly StartedCall[];
}): UIMessageChunk[] {
  const known = new Set([
    ...base.parts.filter(isToolPart).map(({ toolCallId }) => toolCallId),
    ...chunks.flatMap((chunk) => (chunk.type === 'tool-input-available' ? [chunk.toolCallId] : [])),
  ]);

  return started
    .filter(({ toolCallId }) => !known.has(toolCallId))
    .map((call) => ({ type: 'tool-input-available', ...call }));
}

function savedSteps(message: UIMessage): number {
  return message.parts.filter(({ type }) => type === 'step-start').length;
}

function unsavedSteps({
  chunks,
  lastFinish,
  saved,
}: {
  chunks: readonly UIMessageChunk[];
  lastFinish: number;
  saved: number;
}): UIMessageChunk[] {
  if (saved === 0) return chunks.slice(0, lastFinish + 1);

  let steps = 0;

  for (let index = 0; index < lastFinish; index++) {
    if (chunks[index]?.type !== 'start-step') continue;
    if (steps++ === saved) return chunks.slice(index, lastFinish + 1);
  }

  return [];
}

function repairCall({
  part,
  kind,
  rerun,
}: {
  part: ToolPart;
  kind: 'client' | 'resumable' | 'server';
  rerun: boolean;
}): UIMessageChunk[] {
  const unfinished =
    part.state === 'input-streaming' ||
    (part.state === 'input-available' && kind !== 'client') ||
    (part.state === 'approval-responded' && part.approval.approved !== false) ||
    (part.state === 'output-available' && part.preliminary === true);

  if (!unfinished) return [];

  if (rerun && kind === 'resumable' && part.state !== 'input-streaming') {
    if (part.state === 'approval-responded') return [];

    const approvalId = generateId();

    return [
      { type: 'tool-approval-request', approvalId, toolCallId: part.toolCallId, isAutomatic: true },
      { type: 'tool-approval-response', approvalId, approved: true },
    ];
  }

  return [
    {
      type: 'tool-output-error',
      toolCallId: part.toolCallId,
      errorText: INTERRUPTED_TOOL_ERROR,
      toolMetadata: { ...part.toolMetadata, interrupted: true },
    },
  ];
}

function closeOpenParts(chunks: readonly UIMessageChunk[]): UIMessageChunk[] {
  const open = new Map<string, 'text-end' | 'reasoning-end'>();

  for (const chunk of chunks) {
    if (chunk.type === 'text-start') open.set(`text:${chunk.id}`, 'text-end');
    if (chunk.type === 'reasoning-start') open.set(`reasoning:${chunk.id}`, 'reasoning-end');
    if (chunk.type === 'text-end') open.delete(`text:${chunk.id}`);
    if (chunk.type === 'reasoning-end') open.delete(`reasoning:${chunk.id}`);
  }

  return [...open].map(([key, type]) => ({ type, id: key.slice(key.indexOf(':') + 1) }));
}

async function applyChunks(message: UIMessage, chunks: readonly UIMessageChunk[]) {
  let last = message;

  if (chunks.length === 0) return message;

  const stream = new ReadableStream<UIMessageChunk>({
    start: (controller) => {
      for (const chunk of chunks) controller.enqueue(chunk);

      controller.close();
    },
  });

  for await (const next of readUIMessageStream({ message: structuredClone(message), stream })) {
    last = next;
  }

  return last;
}

function lastIndexOf(chunks: readonly UIMessageChunk[], type: UIMessageChunk['type']): number {
  for (let index = chunks.length - 1; index >= 0; index--) {
    if (chunks[index]?.type === type) return index;
  }

  return -1;
}
