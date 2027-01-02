import type { LanguageModelMiddleware } from 'ai';

import type { AnyTool } from '../../tools/types.js';
import { isClientTool } from '../../tools/types.js';

export type ProviderPrompt = Parameters<
  NonNullable<LanguageModelMiddleware['wrapStream']>
>[0]['params']['prompt'];

const LIMIT = 1_250;
const MARKER = '\n[Tool output shortened]\n';
const SIDE = Math.floor((LIMIT - MARKER.length) / 2);

/** Keeps both ends of long tool output without cutting through a surrogate pair. */
export function shortenToolText(text: string): string {
  if (text.length <= LIMIT) return text;

  const head = text.slice(0, SIDE).replace(/[\uD800-\uDBFF]$/, '');
  const tail = text.slice(-SIDE).replace(/^[\uDC00-\uDFFF]/, '');

  return head + MARKER + tail;
}

/**
 * Shortens successful server tool text only in the provider prompt. Subsequent steps carry the SDK's
 * original results, so `previous` restricts the same shortening to the calls from the rejected step.
 */
export function smallerToolPrompt(
  prompt: ProviderPrompt,
  tools: readonly AnyTool[],
  previous?: ReadonlySet<string>,
) {
  const eligible = new Set(
    tools.flatMap((tool) => (isClientTool(tool) || tool.maxOutput === false ? [] : [tool.slug])),
  );

  const calls = new Set<string>();
  const messages = prompt.map((message): ProviderPrompt[number] => {
    if (message.role !== 'tool') return message;

    const content = message.content.map((part) => {
      if (
        part.type !== 'tool-result' ||
        !eligible.has(part.toolName) ||
        (previous && !previous.has(part.toolCallId))
      ) {
        return part;
      }

      const shorten = (value: string) => {
        const text = shortenToolText(value);

        if (text !== value) calls.add(part.toolCallId);

        return text;
      };

      const { output } = part;

      if (output.type === 'text') {
        return { ...part, output: { ...output, value: shorten(output.value) } };
      }

      if (output.type !== 'content') return part;

      const value = output.value.map((item) =>
        item.type === 'text' ? { ...item, text: shorten(item.text) } : item,
      );

      return { ...part, output: { ...output, value } };
    });

    return { ...message, content };
  });

  return calls.size ? { prompt: messages, calls } : undefined;
}
