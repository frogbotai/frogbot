import type { UIMessage, UIMessageChunk } from 'ai';
import { generateId, getToolName, readUIMessageStream } from 'ai';

import { INTERRUPTED_TOOL_ERROR, isToolPart, type ToolPart } from './messages.js';

export type ResumeMessageProps = {
  /** The reply as stored: every step that finished before the turn was cut off. */
  message: UIMessage | undefined;
  messageId: string;
  /** The reply's log, every chunk in order. */
  chunks: readonly UIMessageChunk[];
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
};

/**
 * The reply a cut-off job turn resumes from. A step cut off before it called a tool is dropped, so
 * the model call runs again. One that called a tool is rebuilt from the log and kept, because the
 * call may have run: a resumable call is approved to run again with the same `toolCallId`, any
 * other unfinished call reads as interrupted, and the step is closed.
 */
export async function resumeMessage({
  message,
  messageId,
  chunks,
  toolKind,
  interruptAll = false,
}: ResumeMessageProps): Promise<ResumedMessage> {
  const base: UIMessage = message ?? { id: messageId, role: 'assistant', parts: [] };
  const cut = chunks.slice(lastIndexOf(chunks, 'finish-step') + 1);
  const keepsCut = cut.some(({ type }) => type === 'tool-input-available');
  const kept = keepsCut ? [...cut, ...closeOpenParts(cut)] : [];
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
    message: message || keepsCut ? await applyChunks(base, [...kept, ...repairs]) : undefined,
    keepsCut,
    repairs: [...kept.slice(cut.length), ...repairs],
  };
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
