import type { TextStreamPart, ToolSet } from 'ai';

import type { ErrorResponseOptions } from '../../../errors/envelope.js';
import { extractReasoningMetadata } from '../../../shared/extractReasoningMetadata.js';
import { extractAnthropicStreamErrorInfo } from '../../../shared/extractStreamErrorInfo.js';
import { peekRawValue } from '../../../shared/rawPeek.js';
import { mapStopReason, toAnthropicUsage } from './toAnthropicResponse.js';

/**
 * Creates a TransformStream that converts AI SDK TextStreamParts into
 * Anthropic-formatted SSE strings (`event: <type>\ndata: <json>\n\n`).
 */
export function createAnthropicStreamTransform(
  args: {
    model: string;
  } & ErrorResponseOptions,
): TransformStream<TextStreamPart<ToolSet>, string> {
  const state = createStreamState(args);

  return new TransformStream({
    transform(part, controller) {
      for (const event of partToEvents(part, state)) {
        controller.enqueue(event);
      }
    },
  });
}

type StreamState = {
  messageStarted: boolean;
  blockIndex: number;
  currentToolCallId: string | undefined;
  blockOpen: boolean;
  signatureSent: boolean;
  responseId: string;
  model: string;
  errored: boolean;
  refusalBlockOpen: boolean;
  stopSequence: string | undefined;
  rawUsage: Record<string, unknown> | undefined;
  maskOpts: ErrorResponseOptions;
};

function createStreamState(args: { model: string } & ErrorResponseOptions): StreamState {
  return {
    messageStarted: false,
    blockIndex: 0,
    currentToolCallId: undefined,
    blockOpen: false,
    signatureSent: false,
    responseId: `msg_${crypto.randomUUID().replace(/-/g, '').slice(0, 24)}`,
    model: args.model,
    errored: false,
    refusalBlockOpen: false,
    stopSequence: undefined,
    rawUsage: undefined,
    maskOpts: { requestId: args.requestId, production: args.production },
  };
}

function partToEvents(part: TextStreamPart<ToolSet>, state: StreamState): string[] {
  const events: string[] = [];

  if (state.errored) return events;

  if (!state.messageStarted) {
    state.messageStarted = true;

    events.push(
      formatEvent({
        type: 'message_start',
        message: {
          id: state.responseId,
          type: 'message',
          role: 'assistant',
          content: [],
          model: state.model,
          stop_reason: null,
          stop_sequence: null,
          usage: { input_tokens: 0, output_tokens: 0 },
        },
      }),
      formatEvent({ type: 'ping' }),
    );
  }

  switch (part.type) {
    case 'reasoning-start': {
      events.push(openBlock(state, { type: 'thinking', thinking: '' }));
      break;
    }

    case 'reasoning-delta': {
      events.push(...signatureDelta(state, part));
      if (part.text) {
        events.push(blockDelta(state, { type: 'thinking_delta', thinking: part.text }));
      }

      break;
    }

    case 'reasoning-end': {
      events.push(...signatureDelta(state, part), closeBlock(state));
      break;
    }

    case 'text-start': {
      events.push(openBlock(state, { type: 'text', text: '' }));
      break;
    }

    case 'text-delta': {
      events.push(blockDelta(state, { type: 'text_delta', text: part.text }));
      break;
    }

    case 'text-end': {
      events.push(closeBlock(state));
      break;
    }

    case 'tool-input-start': {
      state.currentToolCallId = part.id;

      events.push(
        openBlock(state, { type: 'tool_use', id: part.id, name: part.toolName, input: {} }),
      );

      break;
    }

    case 'tool-input-delta': {
      events.push(blockDelta(state, { type: 'input_json_delta', partial_json: part.delta }));
      break;
    }

    case 'tool-call': {
      if (state.currentToolCallId === part.toolCallId) {
        state.currentToolCallId = undefined;
      } else {
        const { toolCallId: id, toolName: name, input } = part;
        const inputJson = typeof input === 'string' ? input : JSON.stringify(input);

        events.push(openBlock(state, { type: 'tool_use', id, name, input: {} }));

        if (inputJson && inputJson !== '{}') {
          events.push(blockDelta(state, { type: 'input_json_delta', partial_json: inputJson }));
        }
      }

      events.push(closeBlock(state));
      break;
    }

    case 'finish-step': {
      if (part.response.id) {
        state.responseId = part.response.id;
      }

      if (part.response.modelId) {
        state.model = part.response.modelId;
      }

      const stopSequence = part.providerMetadata?.anthropic?.stopSequence;
      if (typeof stopSequence === 'string') {
        state.stopSequence = stopSequence;
      }

      if (part.usage?.raw) {
        state.rawUsage = part.usage.raw;
      }

      break;
    }

    case 'finish': {
      if (state.refusalBlockOpen) {
        events.push(closeBlock(state));
        state.refusalBlockOpen = false;
      }

      events.push(
        formatEvent({
          type: 'message_delta',
          delta: {
            stop_reason: mapStopReason(part.finishReason, part.rawFinishReason),
            stop_sequence: state.stopSequence ?? null,
          },
          usage: toAnthropicUsage(part.totalUsage, state.rawUsage ?? part.totalUsage.raw),
        }),
        formatEvent({ type: 'message_stop' }),
      );

      break;
    }

    case 'raw': {
      const refusal = peekRawValue(part.rawValue)?.refusal;
      if (!refusal) break;

      if (!state.refusalBlockOpen) {
        events.push(
          openBlock(state, { type: 'text', text: '' }),
          blockDelta(state, { type: 'text_delta', text: '[refusal] ' }),
        );

        state.refusalBlockOpen = true;
      }

      events.push(blockDelta(state, { type: 'text_delta', text: refusal }));
      break;
    }

    case 'error': {
      const { type, message } = extractAnthropicStreamErrorInfo(part.error, state.maskOpts);

      if (state.blockOpen) events.push(closeBlock(state));

      events.push(
        formatEvent({ type: 'error', error: { type, message } }),
        formatEvent({ type: 'message_stop' }),
      );

      state.errored = true;
      break;
    }

    default:
      break;
  }

  return events;
}

function formatEvent(event: { type: string; [field: string]: unknown }): string {
  return `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
}

function openBlock(state: StreamState, block: { type: string; [field: string]: unknown }): string {
  state.blockOpen = true;

  return formatEvent({
    type: 'content_block_start',
    index: state.blockIndex,
    content_block: block,
  });
}

function blockDelta(state: StreamState, delta: { type: string; [field: string]: unknown }): string {
  return formatEvent({ type: 'content_block_delta', index: state.blockIndex, delta });
}

function closeBlock(state: StreamState): string {
  const event = formatEvent({ type: 'content_block_stop', index: state.blockIndex });

  state.blockIndex++;
  state.blockOpen = false;
  state.signatureSent = false;

  return event;
}

function signatureDelta(
  state: StreamState,
  part: { providerMetadata?: Record<string, Record<string, unknown>> },
): string[] {
  const { signature } = extractReasoningMetadata(part.providerMetadata);
  if (!signature || state.signatureSent) return [];

  state.signatureSent = true;

  return [blockDelta(state, { type: 'signature_delta', signature })];
}
