import type { AssistantContent, AssistantModelMessage } from '@ai-sdk/provider-utils';

import type { GatewayLogger } from '../../../../observability/logger.js';
import { cacheOptions } from '../../../../shared/cacheOptions.js';
import type { AnthropicAssistantMessage } from '../types.js';

/**
 * Convert one Anthropic assistant message into an AI SDK assistant message.
 *
 * Supported block types: text, thinking, redacted_thinking, tool_use.
 * Unknown block types are dropped with a warning — they'd only appear from
 * extended-thinking or future block types we haven't modeled yet.
 */
export function parseAssistantMessage(
  msg: AnthropicAssistantMessage,
  messageIndex: number,
  logger: GatewayLogger,
): AssistantModelMessage {
  if (typeof msg.content === 'string') {
    return { role: 'assistant', content: msg.content };
  }

  const parts: Exclude<AssistantContent, string> = [];

  for (const block of msg.content) {
    switch (block.type) {
      case 'text': {
        parts.push({
          type: 'text',
          text: block.text,
          providerOptions: cacheOptions(block.cache_control),
        });

        break;
      }

      case 'thinking': {
        parts.push({
          type: 'reasoning',
          text: block.thinking,
          providerOptions: block.signature
            ? { unknown: { signature: block.signature } }
            : undefined,
        });

        break;
      }

      case 'redacted_thinking': {
        parts.push({
          type: 'reasoning',
          text: '',
          providerOptions: { unknown: { redactedData: block.data } },
        });

        break;
      }

      case 'tool_use': {
        parts.push({
          type: 'tool-call',
          toolCallId: block.id,
          toolName: block.name,
          input: block.input,
          providerOptions: cacheOptions(block.cache_control),
        });

        break;
      }

      default: {
        const blockType: unknown = Reflect.get(block, 'type');

        logger.warn(
          { blockType, messageIndex },
          `unsupported assistant content block type "${String(blockType)}" in messages[${messageIndex}] — skipped`,
        );

        break;
      }
    }
  }

  if (parts.length === 1 && parts[0].type === 'text' && !parts[0].providerOptions) {
    return { role: 'assistant', content: (parts[0] as { type: 'text'; text: string }).text };
  }

  return { role: 'assistant', content: parts.length > 0 ? parts : '' };
}
