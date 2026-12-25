import type { LanguageModelUsage } from 'ai';

import type {
  AnthropicResponse,
  AnthropicResponseBlock,
  AnthropicStopReason,
  AnthropicUsage,
} from './types.js';

export type ToAnthropicResponseArgs = {
  text: string;
  finishReason: string;
  rawFinishReason?: string;
  stopSequence?: string | null;
  usage: AnthropicUsage;
  response: { id?: string; modelId?: string; timestamp?: Date };
  toolCalls?: Array<{ toolCallId: string; toolName: string; args: unknown }>;
  reasoning?: Array<{ text: string; signature?: string; redactedData?: string }>;
  model: string;
};

export function toAnthropicResponse(args: ToAnthropicResponseArgs): AnthropicResponse {
  const {
    text,
    finishReason,
    rawFinishReason,
    stopSequence,
    usage,
    response,
    toolCalls,
    reasoning,
    model,
  } = args;

  const content: AnthropicResponseBlock[] = [];

  if (reasoning) {
    for (const r of reasoning) {
      if (r.redactedData) {
        content.push({ type: 'redacted_thinking', data: r.redactedData });
      } else {
        content.push({ type: 'thinking', thinking: r.text, signature: r.signature ?? '' });
      }
    }
  }

  if (text) {
    content.push({ type: 'text', text });
  }

  if (toolCalls) {
    for (const tc of toolCalls) {
      content.push({
        type: 'tool_use',
        id: tc.toolCallId,
        name: tc.toolName,
        input: typeof tc.args === 'string' ? safeParseJson(tc.args) : tc.args,
      });
    }
  }

  if (content.length === 0) {
    content.push({ type: 'text', text: '' });
  }

  return {
    id: response.id ?? `msg_${crypto.randomUUID().replace(/-/g, '').slice(0, 24)}`,
    type: 'message',
    role: 'assistant',
    content,
    model: response.modelId ?? model,
    stop_reason: mapStopReason(finishReason, rawFinishReason),
    stop_sequence: stopSequence ?? null,
    usage,
  };
}

/**
 * `raw` is Anthropic's own usage object, which holds the counts the AI SDK leaves out. Each caller
 * passes its own, because the AI SDK drops it when it adds up several steps.
 */
export function toAnthropicUsage(
  usage: LanguageModelUsage,
  raw: Record<string, unknown> | undefined,
): AnthropicUsage {
  const cacheWriteTokens = usage.inputTokenDetails?.cacheWriteTokens;
  const cacheReadTokens = usage.inputTokenDetails?.cacheReadTokens;
  const thinkingTokens = rawThinkingTokens(raw) ?? usage.outputTokenDetails?.reasoningTokens;
  const cacheCreation = rawCacheCreation(raw);

  return {
    input_tokens: usage.inputTokens ?? 0,
    output_tokens: usage.outputTokens ?? 0,
    ...(cacheWriteTokens !== undefined && { cache_creation_input_tokens: cacheWriteTokens }),
    ...(cacheReadTokens !== undefined && { cache_read_input_tokens: cacheReadTokens }),
    ...(typeof raw?.service_tier === 'string' && { service_tier: raw.service_tier }),
    ...(thinkingTokens !== undefined && {
      output_tokens_details: { thinking_tokens: thinkingTokens },
    }),
    ...(cacheCreation && { cache_creation: cacheCreation }),
  };
}

function rawThinkingTokens(raw: Record<string, unknown> | undefined): number | undefined {
  const details = raw?.output_tokens_details as Record<string, unknown> | undefined;
  const thinking = details?.thinking_tokens;

  return typeof thinking === 'number' ? thinking : undefined;
}

function rawCacheCreation(
  raw: Record<string, unknown> | undefined,
): AnthropicUsage['cache_creation'] {
  const breakdown = raw?.cache_creation as Record<string, unknown> | undefined;
  const fiveMinutes = breakdown?.ephemeral_5m_input_tokens;
  const oneHour = breakdown?.ephemeral_1h_input_tokens;

  if (typeof fiveMinutes !== 'number' && typeof oneHour !== 'number') return undefined;

  return {
    ephemeral_5m_input_tokens: typeof fiveMinutes === 'number' ? fiveMinutes : 0,
    ephemeral_1h_input_tokens: typeof oneHour === 'number' ? oneHour : 0,
  };
}

function safeParseJson(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return s;
  }
}

const ANTHROPIC_STOP_REASONS: ReadonlySet<string> = new Set([
  'end_turn',
  'max_tokens',
  'stop_sequence',
  'tool_use',
  'refusal',
  'pause_turn',
  'model_context_window_exceeded',
  'compaction',
] satisfies AnthropicStopReason[]);

export function mapStopReason(reason: string, rawReason?: string): AnthropicStopReason {
  if (rawReason !== undefined && ANTHROPIC_STOP_REASONS.has(rawReason)) {
    return rawReason as AnthropicStopReason;
  }

  switch (reason) {
    case 'stop':
      return 'end_turn';
    case 'tool-calls':
      return 'tool_use';
    case 'length':
      return 'max_tokens';
    case 'content-filter':
      return 'refusal';
    case 'error':
    case 'other':
      return 'end_turn';
    default:
      return 'end_turn';
  }
}
