import type { ModelMessage, ToolResultPart } from 'ai';

import { isRecord } from '../../utilities/isRecord.js';

/**
 * The value with every data object's keys in a fixed order. A tool call reads the same on the step
 * that made it and after a reload, so the provider's prompt cache still matches. A class that only
 * holds fields keeps its prototype. Array order stays, and so does any object whose class has
 * methods or getters, such as a `Date`, because a copy could break them.
 */
export function sortKeys<T>(value: T): T {
  if (Array.isArray(value)) return value.map((item: unknown) => sortKeys(item)) as T;
  if (!isData(value)) return value;

  const sorted = Object.fromEntries(
    Object.entries(value)
      .sort(([a], [b]) => a.length - b.length || (a < b ? -1 : 1))
      .map(([key, entry]) => [key, sortKeys(entry)]),
  );

  const prototype = Object.getPrototypeOf(value) as object | null;

  return (
    prototype && prototype !== Object.prototype ? Object.setPrototypeOf(sorted, prototype) : sorted
  ) as T;
}

function isData(value: unknown): value is Record<string, unknown> {
  if (!isRecord(value)) return false;

  let prototype = Object.getPrototypeOf(value) as object | null;

  while (prototype && prototype !== Object.prototype) {
    if (Reflect.ownKeys(prototype).some((key) => key !== 'constructor')) return false;

    prototype = Object.getPrototypeOf(prototype) as object | null;
  }

  return true;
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
