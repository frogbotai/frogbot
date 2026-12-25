import type { FinishReason, TextStreamPart, ToolSet } from 'ai';

import type { ErrorResponseOptions } from '../../../errors/envelope.js';
import { extractOpenAIStreamErrorInfo } from '../../../shared/extractStreamErrorInfo.js';
import { peekRawValue } from '../../../shared/rawPeek.js';
import {
  echoFields,
  reasoningEncryptedContent,
  type ResponseOutcome,
  type ResponsesEchoParams,
  toResponseStatus,
  toResponseUsage,
} from './toResponse.js';

type ResponsesEvent = { type: string; [field: string]: unknown };

type ResponsesToolCallState = {
  callId: string;
  toolName: string;
  outputIndex: number;
  itemId: string;
  arguments: string;
};

type ResponsesReasoningState = {
  outputIndex: number;
  itemId: string;
  summaryText: string;
  encryptedContent?: string;
};

type ResponsesStreamState = {
  responseId: string;
  messageId: string;
  createdAt: number;
  model: string;
  started: boolean;
  outputStarted: boolean;
  textOutputIndex: number;
  text: string;
  serviceTier?: string;
  nextOutputIndex: number;
  sequenceNumber: number;
  reasoning: ResponsesReasoningState | null;
  toolCalls: Map<string, ResponsesToolCallState>;
  finishReason?: FinishReason;
  errorInfo?: { code?: string | null; message: string };
  usage: Record<string, unknown> | null;
  body: ResponsesEchoParams;
  maskOpts: ErrorResponseOptions;
};

export function createResponsesStreamTransform(
  args: {
    model: string;
    previousResponseId?: string | null;
    body?: ResponsesEchoParams;
  } & ErrorResponseOptions,
): TransformStream<TextStreamPart<ToolSet>, string> {
  const state: ResponsesStreamState = {
    responseId: `resp_${crypto.randomUUID()}`,
    messageId: `msg_${crypto.randomUUID()}`,
    createdAt: Math.floor(Date.now() / 1000),
    model: args.model,
    started: false,
    outputStarted: false,
    textOutputIndex: 0,
    text: '',
    serviceTier: undefined,
    nextOutputIndex: 0,
    sequenceNumber: 0,
    reasoning: null,
    toolCalls: new Map(),
    usage: null,
    body: args.body ?? {},
    maskOpts: { requestId: args.requestId, production: args.production },
  };

  return new TransformStream({
    transform(part, controller) {
      const events = partToEvents(part, state);
      if (!state.started && events.length > 0 && part.type !== 'error') {
        emitPreamble(controller, state, args.previousResponseId);
      }

      for (const event of events) {
        enqueue(controller, state, event);
      }
    },
    flush(controller) {
      if (!state.started) {
        emitPreamble(controller, state, args.previousResponseId);
      }

      if (state.outputStarted) {
        enqueue(controller, state, {
          type: 'response.output_text.done',
          item_id: state.messageId,
          output_index: state.textOutputIndex,
          content_index: 0,
          text: state.text,
        });

        enqueue(controller, state, {
          type: 'response.content_part.done',
          item_id: state.messageId,
          output_index: state.textOutputIndex,
          content_index: 0,
          part: { type: 'output_text', text: state.text, annotations: [] },
        });

        enqueue(controller, state, {
          type: 'response.output_item.done',
          output_index: state.textOutputIndex,
          item: messageItem(state, 'completed'),
        });
      }

      const outcome = toResponseStatus(state.finishReason ?? 'stop');

      enqueue(controller, state, {
        type: `response.${outcome.status}`,
        response: responseEnvelope(state, args.previousResponseId, outcome),
      });
    },
  });
}

function emitPreamble(
  controller: TransformStreamDefaultController<string>,
  state: ResponsesStreamState,
  previousResponseId: string | null | undefined,
) {
  state.started = true;

  enqueue(controller, state, {
    type: 'response.created',
    response: responseEnvelope(state, previousResponseId),
  });

  enqueue(controller, state, {
    type: 'response.in_progress',
    response: responseEnvelope(state, previousResponseId),
  });
}

function partToEvents(
  part: TextStreamPart<ToolSet>,
  state: ResponsesStreamState,
): ResponsesEvent[] {
  switch (part.type) {
    case 'text-delta': {
      const events = ensureOutputStarted(state);
      state.text += part.text;

      events.push({
        type: 'response.output_text.delta',
        item_id: state.messageId,
        output_index: state.textOutputIndex,
        content_index: 0,
        delta: part.text,
      });

      return events;
    }

    case 'reasoning-start': {
      const outputIndex = state.nextOutputIndex++;

      state.reasoning = {
        outputIndex,
        itemId: `rs_${crypto.randomUUID()}`,
        summaryText: '',
        encryptedContent: reasoningEncryptedContent(part.providerMetadata),
      };

      return [
        {
          type: 'response.output_item.added',
          output_index: outputIndex,
          item: reasoningItem(state.reasoning, 'in_progress'),
        },
        {
          type: 'response.reasoning_summary_part.added',
          item_id: state.reasoning.itemId,
          output_index: outputIndex,
          summary_index: 0,
          part: { type: 'summary_text', text: '' },
        },
      ];
    }

    case 'reasoning-delta': {
      const reasoning = state.reasoning;
      if (!reasoning) return [];

      reasoning.summaryText += part.text;

      return [
        {
          type: 'response.reasoning_summary_text.delta',
          item_id: reasoning.itemId,
          output_index: reasoning.outputIndex,
          summary_index: 0,
          delta: part.text,
        },
      ];
    }

    case 'reasoning-end': {
      const reasoning = state.reasoning;
      if (!reasoning) return [];

      reasoning.encryptedContent =
        reasoningEncryptedContent(part.providerMetadata) ?? reasoning.encryptedContent;

      return [
        {
          type: 'response.reasoning_summary_text.done',
          item_id: reasoning.itemId,
          output_index: reasoning.outputIndex,
          summary_index: 0,
          text: reasoning.summaryText,
        },
        {
          type: 'response.reasoning_summary_part.done',
          item_id: reasoning.itemId,
          output_index: reasoning.outputIndex,
          summary_index: 0,
          part: { type: 'summary_text', text: reasoning.summaryText },
        },
        {
          type: 'response.output_item.done',
          output_index: reasoning.outputIndex,
          item: reasoningItem(reasoning, 'completed'),
        },
      ];
    }

    case 'finish-step': {
      state.finishReason = part.finishReason;
      state.usage = toResponseUsage(part.usage);

      return [];
    }

    case 'raw': {
      const extras = peekRawValue(part.rawValue);
      if (extras?.serviceTier) {
        state.serviceTier = extras.serviceTier;
      }

      return [];
    }

    case 'tool-input-start': {
      return [startToolCall(state, { callId: part.id, toolName: part.toolName }).added];
    }

    case 'tool-input-delta': {
      const call = state.toolCalls.get(part.id);
      if (!call) return [];
      call.arguments += part.delta;

      return [
        {
          type: 'response.function_call_arguments.delta',
          item_id: call.itemId,
          output_index: call.outputIndex,
          delta: part.delta,
        },
      ];
    }

    case 'tool-input-end': {
      const call = state.toolCalls.get(part.id);

      return call ? toolCallDone(call) : [];
    }

    case 'tool-call': {
      const { toolCallId: callId, toolName, input } = part;
      const started = state.toolCalls.get(callId);

      if (!started) {
        const args = typeof input === 'string' ? input : JSON.stringify(input ?? {});
        const { call, added } = startToolCall(state, { callId, toolName, args });

        return [added, ...toolCallDone(call)];
      }

      if (!started.arguments && input != null) {
        started.arguments = typeof input === 'string' ? input : JSON.stringify(input);
      }

      return [];
    }

    case 'error': {
      const error = extractOpenAIStreamErrorInfo(part.error, state.maskOpts);
      state.finishReason = 'error';
      state.errorInfo = { code: error.code, message: error.message };

      return [
        {
          type: 'error',
          error: { message: error.message, type: error.type, code: error.code },
        },
      ];
    }

    default:
      return [];
  }
}

function startToolCall(
  state: ResponsesStreamState,
  { callId, toolName, args = '' }: { callId: string; toolName: string; args?: string },
): { call: ResponsesToolCallState; added: ResponsesEvent } {
  const call: ResponsesToolCallState = {
    callId,
    toolName,
    outputIndex: state.nextOutputIndex++,
    itemId: `fc_${crypto.randomUUID()}`,
    arguments: args,
  };

  state.toolCalls.set(callId, call);

  return {
    call,
    added: {
      type: 'response.output_item.added',
      output_index: call.outputIndex,
      item: functionCallItem(call, 'in_progress'),
    },
  };
}

function toolCallDone(call: ResponsesToolCallState): ResponsesEvent[] {
  return [
    {
      type: 'response.function_call_arguments.done',
      item_id: call.itemId,
      output_index: call.outputIndex,
      arguments: call.arguments,
    },
    {
      type: 'response.output_item.done',
      output_index: call.outputIndex,
      item: functionCallItem(call, 'completed'),
    },
  ];
}

function ensureOutputStarted(state: ResponsesStreamState): ResponsesEvent[] {
  if (state.outputStarted) return [];
  state.outputStarted = true;
  state.textOutputIndex = state.nextOutputIndex++;

  return [
    {
      type: 'response.output_item.added',
      output_index: state.textOutputIndex,
      item: messageItem(state, 'in_progress'),
    },
    {
      type: 'response.content_part.added',
      item_id: state.messageId,
      output_index: state.textOutputIndex,
      content_index: 0,
      part: { type: 'output_text', text: '', annotations: [] },
    },
  ];
}

function functionCallItem(call: ResponsesToolCallState, status: 'in_progress' | 'completed') {
  return {
    id: call.itemId,
    type: 'function_call',
    status,
    call_id: call.callId,
    name: call.toolName,
    arguments: call.arguments,
  };
}

function reasoningItem(reasoning: ResponsesReasoningState, status: 'in_progress' | 'completed') {
  return {
    id: reasoning.itemId,
    type: 'reasoning',
    status,
    summary:
      status === 'completed' && reasoning.summaryText
        ? [{ type: 'summary_text', text: reasoning.summaryText }]
        : [],
    ...(status === 'completed' && reasoning.encryptedContent != null
      ? { encrypted_content: reasoning.encryptedContent }
      : {}),
  };
}

function responseEnvelope(
  state: ResponsesStreamState,
  previousResponseId: string | null | undefined,
  outcome?: ResponseOutcome,
) {
  const status = outcome?.status ?? 'in_progress';

  return {
    id: state.responseId,
    object: 'response',
    created_at: state.createdAt,
    completed_at: status === 'completed' ? state.createdAt : null,
    status,
    error: status === 'failed' ? failedError(state) : null,
    incomplete_details: outcome?.incompleteDetails ?? null,
    model: state.model,
    previous_response_id: previousResponseId ?? null,
    ...echoFields(state.body),
    ...(state.serviceTier ? { service_tier: state.serviceTier } : {}),
    output: outcome ? completedOutput(state) : [],
    output_text: outcome ? state.text : undefined,
    usage: outcome && status !== 'failed' ? state.usage : null,
  };
}

function failedError(state: ResponsesStreamState) {
  return {
    code: state.errorInfo?.code ?? 'server_error',
    message: state.errorInfo?.message ?? 'The model failed to generate a response.',
  };
}

function completedOutput(state: ResponsesStreamState) {
  const items: Array<{ outputIndex: number; item: Record<string, unknown> }> = [];
  if (state.reasoning) {
    items.push({
      outputIndex: state.reasoning.outputIndex,
      item: reasoningItem(state.reasoning, 'completed'),
    });
  }

  if (state.outputStarted) {
    items.push({
      outputIndex: state.textOutputIndex,
      item: messageItem(state, 'completed'),
    });
  }

  for (const call of state.toolCalls.values()) {
    items.push({
      outputIndex: call.outputIndex,
      item: functionCallItem(call, 'completed'),
    });
  }

  return items.sort((a, b) => a.outputIndex - b.outputIndex).map((entry) => entry.item);
}

function messageItem(state: ResponsesStreamState, status: 'in_progress' | 'completed') {
  return {
    id: state.messageId,
    type: 'message',
    role: 'assistant',
    status,
    content: [
      {
        type: 'output_text',
        text: status === 'completed' ? state.text : '',
        annotations: [],
      },
    ],
  };
}

function enqueue(
  controller: TransformStreamDefaultController<string>,
  state: ResponsesStreamState,
  event: ResponsesEvent,
) {
  const payload = { ...event, sequence_number: state.sequenceNumber++ };

  controller.enqueue(`event: ${event.type}\ndata: ${JSON.stringify(payload)}\n\n`);
}
