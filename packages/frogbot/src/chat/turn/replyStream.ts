import type { UIMessage, UIMessageChunk } from 'ai';
import { createUIMessageStream, parsePartialJson } from 'ai';

import { isToolPart } from './messages.js';

type SaveMessage = (event: { responseMessage: UIMessage }) => Promise<void>;

export type ReplyStreamProps = Pick<
  Parameters<typeof createUIMessageStream<UIMessage>>[0],
  'execute' | 'generateId' | 'onError' | 'originalMessages'
> & {
  onStepEnd: SaveMessage;
  onEnd: SaveMessage;
};

/**
 * `createUIMessageStream` for a turn's reply. The AI SDK parses a tool call's whole partial input
 * again on every delta, so the deltas pass it as transient data parts, and an input that never
 * finished is parsed once, when its message is saved. Each step keeps its own inputs, because a
 * provider may use a call id again in a later step.
 *
 * Workaround: https://github.com/vercel/ai/issues/15670, remove when `processUIMessageStream` stops
 * parsing the whole input on every `tool-input-delta`.
 */
export function createReplyStream({
  execute,
  onStepEnd,
  onEnd,
  ...options
}: ReplyStreamProps): ReadableStream<UIMessageChunk> {
  const inputs = new Map<string, string | undefined>();
  const held = new WeakMap<UIMessageChunk, UIMessageChunk>();
  const last = options.originalMessages?.at(-1);
  let step = last?.role === 'assistant' ? last.parts.filter(isStepStart).length : 0;

  const hold = (chunk: UIMessageChunk): UIMessageChunk => {
    if (chunk.type === 'start-step') step += 1;
    if (chunk.type === 'reset-step') {
      for (const key of inputs.keys()) if (key.startsWith(inputKey(step, ''))) inputs.delete(key);
    }

    if (chunk.type === 'tool-input-start') inputs.set(inputKey(step, chunk.toolCallId), undefined);
    if (chunk.type !== 'tool-input-delta') return chunk;

    const key = inputKey(step, chunk.toolCallId);

    if (!inputs.has(key)) return chunk;

    const stand: UIMessageChunk = { type: 'data-held-input', transient: true, data: undefined };

    inputs.set(key, (inputs.get(key) ?? '') + chunk.inputTextDelta);
    held.set(stand, chunk);

    return stand;
  };

  const withInputs =
    (save: SaveMessage): SaveMessage =>
    async ({ responseMessage }) =>
      save({ responseMessage: await withPartialInputs(responseMessage, inputs) });

  return createUIMessageStream({
    ...options,
    execute: ({ writer }) =>
      execute({
        writer: {
          ...writer,
          write: (chunk) => writer.write(hold(chunk)),
          merge: (stream) => writer.merge(stream.pipeThrough(mapChunks(hold))),
        },
      }),
    onStepEnd: withInputs(onStepEnd),
    onEnd: withInputs(onEnd),
  }).pipeThrough(mapChunks((chunk) => held.get(chunk) ?? chunk));
}

const isStepStart = ({ type }: UIMessage['parts'][number]) => type === 'step-start';

const inputKey = (step: number, toolCallId: string) => `${step}:${toolCallId}`;

const mapChunks = (map: (chunk: UIMessageChunk) => UIMessageChunk) =>
  new TransformStream<UIMessageChunk, UIMessageChunk>({
    transform(chunk, controller) {
      controller.enqueue(map(chunk));
    },
  });

async function withPartialInputs(
  message: UIMessage,
  inputs: ReadonlyMap<string, string | undefined>,
): Promise<UIMessage> {
  const parts: UIMessage['parts'] = [];
  let step = 0;

  for (const part of message.parts) {
    if (isStepStart(part)) step += 1;

    const text =
      isToolPart(part) && part.state === 'input-streaming'
        ? inputs.get(inputKey(step, part.toolCallId))
        : undefined;

    parts.push(text === undefined ? part : await withPartialInput(part, text));
  }

  return { ...message, parts };
}

async function withPartialInput(
  part: UIMessage['parts'][number],
  text: string,
): Promise<UIMessage['parts'][number]> {
  if (!isToolPart(part) || part.state !== 'input-streaming') return part;

  const input = part.inputEncoding === 'text' ? text : (await parsePartialJson(text)).value;

  return { ...part, input, rawInput: text };
}
