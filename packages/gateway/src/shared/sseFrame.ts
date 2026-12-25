/**
 * One server-sent event: a payload, a named payload (Anthropic), a heartbeat comment, or the
 * closing `[DONE]`.
 */
export type SseFrame =
  | { kind: 'data'; data: unknown }
  | { kind: 'event'; event: string; data: unknown }
  | { kind: 'comment'; text: string }
  | { kind: 'done' };

/** Serialize a single frame to its wire representation. */
export function serializeSseFrame(frame: SseFrame): string {
  switch (frame.kind) {
    case 'data':
      return `data: ${JSON.stringify(frame.data)}\n\n`;
    case 'event':
      return `event: ${frame.event}\ndata: ${JSON.stringify(frame.data)}\n\n`;
    case 'comment':
      return `: ${frame.text}\n\n`;
    case 'done':
      return 'data: [DONE]\n\n';
  }
}
