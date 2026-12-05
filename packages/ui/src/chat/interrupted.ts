import { isToolUIPart, type UIMessage } from 'ai';

import type { ToolPartValue } from './tool-registry.js';

/** The error the server stores for a call a stop or a crash cut off, as it reads to the model. */
export const INTERRUPTED_TOOL_ERROR = 'Interrupted before the tool call completed.';

/**
 * Whether a call was cut off before it finished. The server settles such a call as `output-error`
 * marked `toolMetadata.interrupted`; chats stored before the marker carry only its error text.
 */
export function isInterruptedCall(part: ToolPartValue): boolean {
  return (
    part.state === 'output-error' &&
    (part.toolMetadata?.interrupted === true || part.errorText === INTERRUPTED_TOOL_ERROR)
  );
}

/**
 * Settles the calls a stop cut off the way the server stores them, so a stopped call reads the
 * same before and after a reload. Calls the provider ran are left alone, as on the server.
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
