import { type ChatTransport, isToolUIPart, type UIMessage, type UIMessageChunk } from 'ai';

import type { ToolPartValue } from './tool-registry.js';

/** The error the server stores for a call a stop or a crash cut off, as it reads to the model. */
export const INTERRUPTED_TOOL_ERROR = 'Interrupted before the tool call completed.';

/**
 * Whether a call was cut off before it finished. The server settles such a call as `output-error`
 * marked `toolMetadata.interrupted`.
 */
export function isInterruptedCall(part: ToolPartValue): boolean {
  return part.state === 'output-error' && part.toolMetadata?.interrupted === true;
}

/**
 * Settles the calls a stop or a cut-off turn left unfinished the way the server stores them, so a
 * stopped call reads the same before and after a reload. Calls the provider ran are left alone, as
 * on the server.
 */
export function interruptCalls(parts: UIMessage['parts']): UIMessage['parts'] {
  return parts.map((part) =>
    isToolUIPart(part) &&
    part.providerExecuted !== true &&
    (part.state === 'input-streaming' || part.state === 'input-available')
      ? {
          ...part,
          state: 'output-error',
          input: part.input,
          errorText: INTERRUPTED_TOOL_ERROR,
          toolMetadata: { ...part.toolMetadata, interrupted: true },
        }
      : part,
  );
}

/** Whether a saved reply ran to its end: its last visible part is text, not a call or nothing. */
export function endsWithAnswer(message: UIMessage): boolean {
  const last = message.parts
    .filter((part) => part.type !== 'step-start' && !part.type.startsWith('data-'))
    .at(-1);

  return message.role === 'assistant' && last?.type === 'text';
}

/** The notice for a reply whose stream closed before it finished, with no error to show. */
export const CUT_OFF_REPLY_ERROR = 'The reply was interrupted before it finished.';

/**
 * How the last stream a transport sent ended: `open` until a `finish` or `abort` chunk arrives,
 * and `undefined` before any stream. A stream that closes while still `open` was cut off, though
 * the AI SDK reports that as a normal finish.
 */
export type StreamEnd = 'open' | 'finish' | 'abort' | undefined;

/** Wraps a transport so `end()` tells how the stream it sent last ended. */
export function watchStreamEnd(transport: ChatTransport<UIMessage>): {
  transport: ChatTransport<UIMessage>;
  end: () => StreamEnd;
} {
  let end: StreamEnd;

  const watch = (stream: ReadableStream<UIMessageChunk>) => {
    end = 'open';

    return stream.pipeThrough(
      new TransformStream<UIMessageChunk, UIMessageChunk>({
        transform: (chunk, controller) => {
          if (chunk.type === 'finish' || chunk.type === 'abort') end = chunk.type;

          controller.enqueue(chunk);
        },
      }),
    );
  };

  return {
    transport: {
      ...(transport.resumeStreamIsReplay === undefined
        ? {}
        : { resumeStreamIsReplay: transport.resumeStreamIsReplay }),
      ...(transport.close ? { close: () => transport.close?.() } : {}),
      sendMessages: async (options) => {
        end = 'open';

        return watch(await transport.sendMessages(options));
      },
      reconnectToStream: async (options) => {
        const stream = await transport.reconnectToStream(options);

        return stream && watch(stream);
      },
    },
    end: () => end,
  };
}
