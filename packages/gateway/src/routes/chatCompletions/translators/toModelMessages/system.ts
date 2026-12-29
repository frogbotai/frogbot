import type { SystemModelMessage } from '@ai-sdk/provider-utils';

import type { GatewayLogger } from '../../../../observability/logger.js';
import { cacheOptions } from '../../../../shared/cacheOptions.js';
import type { OpenAISystemMessage, OpenAIUnknownMessage } from '../types.js';

export function parseSystemMessage(msg: OpenAISystemMessage): SystemModelMessage {
  const content = Array.isArray(msg.content)
    ? msg.content.map((part) => part.text).join('')
    : msg.content;

  return { role: 'system', content, providerOptions: cacheOptions(msg.cache_control) };
}

/**
 * Like `parseSystemMessage`, but preserves part-level `cache_control`
 * (`content: [{ type: 'text', text, cache_control }]`, the shape Anthropic and
 * OpenRouter document for chat completions). Joining the parts would drop the
 * breakpoint, so when any part carries one, each part becomes its own system
 * message — mirroring how `/v1/messages` maps system blocks.
 */
export function parseSystemMessages(msg: OpenAISystemMessage): SystemModelMessage[] {
  const parts = Array.isArray(msg.content) ? msg.content : [];
  if (!parts.some((part) => part.cache_control)) return [parseSystemMessage(msg)];

  return parts.map((part, index) => {
    const cacheControl =
      part.cache_control ?? (index === parts.length - 1 ? msg.cache_control : undefined);

    return { role: 'system', content: part.text, providerOptions: cacheOptions(cacheControl) };
  });
}

export function parseUnknownMessage(
  msg: OpenAIUnknownMessage,
  logger: GatewayLogger,
): SystemModelMessage {
  const content = typeof msg.content === 'string' ? msg.content : JSON.stringify(msg.content ?? '');
  logger.warn({ role: msg.role }, `unknown message role "${msg.role}" — forwarding as system`);

  return { role: 'system', content: `[role=${msg.role}] ${content}` };
}
