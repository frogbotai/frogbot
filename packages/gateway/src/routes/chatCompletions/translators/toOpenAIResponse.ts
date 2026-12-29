import type { LanguageModelUsage } from 'ai';

import { normalizeToolName } from '../../../shared/normalizeToolName.js';
import { stripEmptyKeys } from '../../../shared/stripEmptyKeys.js';
import type {
  OpenAIChatResponse,
  OpenAIChoice,
  OpenAIReasoningDetail,
  OpenAIToolCall,
  OpenAIUsage,
} from './types.js';

export function toOpenAIResponse(args: {
  text: string;
  finishReason: string;
  usage: LanguageModelUsage;
  response: { id?: string; modelId?: string; timestamp?: Date; body?: unknown };
  toolCalls?: Array<{ toolCallId: string; toolName: string; args: unknown }>;
  reasoningDetails?: OpenAIReasoningDetail[];
  reasoningContent?: string;
  serviceTier?: string;
  model: string;
}): OpenAIChatResponse {
  const {
    text,
    finishReason,
    usage,
    response,
    toolCalls,
    reasoningDetails,
    reasoningContent,
    serviceTier,
    model,
  } = args;

  const message: OpenAIChoice['message'] = {
    role: 'assistant',
    content: text || null,
  };

  const refusal = extractRefusal(response.body);
  if (refusal !== undefined) {
    message.refusal = refusal;
  }

  if (reasoningContent) {
    message.reasoning_content = reasoningContent;
  }

  if (reasoningDetails && reasoningDetails.length > 0) {
    message.reasoning_details = reasoningDetails;
  }

  if (toolCalls && toolCalls.length > 0) {
    message.tool_calls = toolCalls.map((tc): OpenAIToolCall => ({
      id: tc.toolCallId,
      type: 'function',
      function: {
        name: normalizeToolName(tc.toolName),
        arguments: typeof tc.args === 'string' ? tc.args : JSON.stringify(stripEmptyKeys(tc.args)),
      },
    }));
  }

  return {
    id: response.id ?? `chatcmpl-${crypto.randomUUID()}`,
    object: 'chat.completion',
    created: response.timestamp
      ? Math.floor(response.timestamp.getTime() / 1000)
      : Math.floor(Date.now() / 1000),
    model: response.modelId ?? model,
    choices: [
      {
        index: 0,
        message,
        finish_reason: mapFinishReason(finishReason),
      },
    ],
    usage: toOpenAIUsage(usage),
    ...(serviceTier ? { service_tier: serviceTier } : {}),
  };
}

function extractRefusal(body: unknown): string | undefined {
  if (typeof body !== 'object' || body === null) return undefined;
  const choices = (body as Record<string, unknown>).choices;
  if (!Array.isArray(choices) || choices.length === 0) return undefined;
  const first = choices[0];
  if (typeof first !== 'object' || first === null) return undefined;
  const message = (first as Record<string, unknown>).message;
  if (typeof message !== 'object' || message === null) return undefined;
  const refusal = (message as Record<string, unknown>).refusal;

  return typeof refusal === 'string' && refusal.length > 0 ? refusal : undefined;
}

export function toOpenAIUsage(usage: LanguageModelUsage): OpenAIUsage {
  const cached = usage.inputTokenDetails?.cacheReadTokens;
  const cacheWrite = usage.inputTokenDetails?.cacheWriteTokens;
  const reasoning = usage.outputTokenDetails?.reasoningTokens;

  return {
    prompt_tokens: usage.inputTokens ?? 0,
    completion_tokens: usage.outputTokens ?? 0,
    total_tokens: usage.totalTokens ?? 0,
    ...((cached !== undefined || cacheWrite !== undefined) && {
      prompt_tokens_details: {
        ...(cached !== undefined && { cached_tokens: cached }),
        ...(cacheWrite !== undefined && { cache_write_tokens: cacheWrite }),
      },
    }),
    ...(reasoning !== undefined && { completion_tokens_details: { reasoning_tokens: reasoning } }),
  };
}

export function mapFinishReason(reason: string): string {
  switch (reason) {
    case 'stop':
      return 'stop';
    case 'length':
      return 'length';
    case 'tool-calls':
      return 'tool_calls';
    case 'content-filter':
      return 'content_filter';
    case 'error':
      return 'error';
    case 'other':
    case 'unknown':
      return 'other';
    default:
      return 'stop';
  }
}
