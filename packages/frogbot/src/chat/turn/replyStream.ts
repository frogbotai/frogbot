import type { UIMessage, UIMessageChunk } from 'ai';
import { createUIMessageStream, parsePartialJson } from 'ai';

import { isToolPart } from './messages.js';

const HELD_INPUT = 'data-held-input';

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
 * finished is parsed once, when its message is saved.
 */
export function createReplyStream({
  execute,
  onStepEnd,
  onEnd,
  ...options
}: ReplyStreamProps): ReadableStream<UIMessageChunk> {
  const inputs = new Map<string, string>();

  const hold = () =>
    new TransformStream<UIMessageChunk, UIMessageChunk>({
      transform(chunk, controller) {
        if (chunk.type === 'tool-input-start') inputs.delete(chunk.toolCallId);

        if (chunk.type !== 'tool-input-delta') {
          controller.enqueue(chunk);

          return;
        }

        const text = inputs.get(chunk.toolCallId) ?? '';

        inputs.set(chunk.toolCallId, text + chunk.inputTextDelta);
        controller.enqueue({ type: HELD_INPUT, transient: true, data: chunk });
      },
    });

  const release = new TransformStream<UIMessageChunk, UIMessageChunk>({
    transform(chunk, controller) {
      controller.enqueue(chunk.type === HELD_INPUT ? (chunk.data as UIMessageChunk) : chunk);
    },
  });

  const withInputs =
    (save: SaveMessage): SaveMessage =>
    async ({ responseMessage }) =>
      save({
        responseMessage: {
          ...responseMessage,
          parts: await Promise.all(
            responseMessage.parts.map((part) => withPartialInput(part, inputs)),
          ),
        },
      });

  return createUIMessageStream({
    ...options,
    execute: ({ writer }) =>
      execute({
        writer: { ...writer, merge: (stream) => writer.merge(stream.pipeThrough(hold())) },
      }),
    onStepEnd: withInputs(onStepEnd),
    onEnd: withInputs(onEnd),
  }).pipeThrough(release);
}

async function withPartialInput(
  part: UIMessage['parts'][number],
  inputs: ReadonlyMap<string, string>,
): Promise<UIMessage['parts'][number]> {
  if (!isToolPart(part) || part.state !== 'input-streaming') return part;

  const text = inputs.get(part.toolCallId);

  if (text === undefined) return part;

  const input = part.inputEncoding === 'text' ? text : (await parsePartialJson(text)).value;

  return { ...part, input, rawInput: text };
}
