import type { UIMessageChunk, UIMessageStreamWriter } from 'ai';

import type { ToolActivity } from '../../agents/tools.js';

/** One piece of a running tool call's live output: `delta` starts at character `offset`. */
export type ToolOutputData = { toolCallId: string; offset: number; delta: string };

export const TOOL_OUTPUT_PART = 'data-tool-output';

/**
 * Sends each tool call's `ctx.output` into a turn's UI stream as a transient `data-tool-output`
 * part, which clients show live and never save. Output before the stream starts waits for it.
 */
export function liveToolOutput() {
  let writer: UIMessageStreamWriter | undefined;
  const pending: UIMessageChunk[] = [];

  return {
    sink: ({ toolCallId, offset, delta }: ToolActivity) => {
      if (offset === undefined || delta === undefined) return;

      const data: ToolOutputData = { toolCallId, offset, delta };
      const chunk: UIMessageChunk = { type: TOOL_OUTPUT_PART, transient: true, data };

      if (writer) writer.write(chunk);
      else pending.push(chunk);
    },
    attach: (next: UIMessageStreamWriter) => {
      writer = next;

      for (const chunk of pending.splice(0)) next.write(chunk);
    },
  };
}
