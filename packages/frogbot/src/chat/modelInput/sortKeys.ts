import type { ModelMessage, ToolResultPart } from 'ai';

import { isRecord } from '../../utilities/isRecord.js';

/**
 * The value with every plain object's keys in the order Postgres `jsonb` keeps them, shortest first
 * and then alphabetical. A tool call reads the same on the step that made it and after a reload, so
 * the provider's prompt cache still matches. Array order, dates and class instances are kept.
 */
export function sortKeys<T>(value: T): T {
  if (Array.isArray(value)) return value.map((item: unknown) => sortKeys(item)) as T;
  if (!isPlain(value)) return value;

  return Object.fromEntries(
    Object.entries(value)
      .sort(([a], [b]) => a.length - b.length || (a < b ? -1 : 1))
      .map(([key, entry]) => [key, sortKeys(entry)]),
  ) as T;
}

function isPlain(value: unknown): value is Record<string, unknown> {
  if (!isRecord(value)) return false;

  const prototype: unknown = Object.getPrototypeOf(value);

  return prototype === Object.prototype || prototype === null;
}

/** The messages with {@link sortKeys} applied to each tool call's input and each JSON tool result. */
export function sortToolKeys(messages: ModelMessage[]): ModelMessage[] {
  return messages.map((message): ModelMessage => {
    if (message.role === 'tool') {
      return {
        ...message,
        content: message.content.map((part) => (part.type === 'tool-result' ? result(part) : part)),
      };
    }

    if (message.role !== 'assistant' || typeof message.content === 'string') return message;

    return {
      ...message,
      content: message.content.map((part) => {
        if (part.type === 'tool-call') return { ...part, input: sortKeys(part.input) };

        return part.type === 'tool-result' ? result(part) : part;
      }),
    };
  });
}

function result(part: ToolResultPart): ToolResultPart {
  const { output } = part;

  return output.type === 'json' || output.type === 'error-json'
    ? { ...part, output: { ...output, value: sortKeys(output.value) } }
    : part;
}
