import { getToolName, isToolUIPart, type UIMessage } from 'ai';

import type { ToolPartValue } from './tool-registry.js';

/** One task on a chat's to-do list, as the `todos` field stores it. */
export type Todo = {
  content: string;
  status: 'completed' | 'in_progress' | 'pending';
};

export const isTodo = (value: unknown): value is Todo => {
  if (!value || typeof value !== 'object') return false;
  const todo = value as Record<string, unknown>;

  return (
    typeof todo.content === 'string' &&
    (todo.status === 'completed' || todo.status === 'in_progress' || todo.status === 'pending')
  );
};

const todosOf = (value: unknown): Todo[] | undefined =>
  Array.isArray(value) ? value.filter(isTodo) : undefined;

/** The list a to-do call shows: a write's input or a read's output, whatever its state. */
export function partTodos(part: ToolPartValue): Todo[] {
  const input = part.input as { todos?: unknown } | undefined;

  return (
    (part.state === 'output-available' ? todosOf(part.output) : undefined) ??
    todosOf(input?.todos) ??
    []
  );
}

function savedTodos(part: ToolPartValue): Todo[] | undefined {
  if (part.state !== 'output-available') return undefined;

  const name = getToolName(part);
  if (name === 'write_todos') return todosOf((part.input as { todos?: unknown }).todos);
  if (name === 'read_todos') return todosOf(part.output);

  return undefined;
}

const failed = (part: ToolPartValue) =>
  part.state === 'output-error' || part.state === 'output-denied';

/**
 * The current turn's to-do list: the latest finished `write_todos` input or `read_todos` output
 * after the last user message, so a turn that doesn't touch the list never shows an earlier one.
 * Streaming, failed and denied calls never change it.
 */
export function todoList(messages: readonly UIMessage[]): Todo[] {
  for (let m = messages.length - 1; m >= 0; m--) {
    const { parts, role } = messages[m];
    if (role === 'user') break;

    for (let p = parts.length - 1; p >= 0; p--) {
      const part = parts[p];
      const todos = isToolUIPart(part) ? savedTodos(part) : undefined;
      if (todos) return todos;
    }
  }

  return [];
}

/**
 * The Task List card of each message: its first `write_todos` call that didn't fail, mapped to the
 * message's latest finished list, so one card per turn shows where the plan ended up. The message's
 * other to-do calls fold like any tool call.
 */
export function todoCards(messages: readonly UIMessage[]): Map<string, Todo[]> {
  const cards = new Map<string, Todo[]>();

  for (const { parts } of messages) {
    let card: ToolPartValue | undefined;
    let latest: Todo[] | undefined;

    for (const part of parts) {
      if (!isToolUIPart(part)) continue;
      if (!card && getToolName(part) === 'write_todos' && !failed(part)) card = part;
      latest = savedTodos(part) ?? latest;
    }

    if (card) cards.set(card.toolCallId, latest ?? partTodos(card));
  }

  return cards;
}

/** The step being worked on: the one in progress, else the next pending one, with its index. */
export function activeTodo(todos: readonly Todo[]): { index: number; todo: Todo } | undefined {
  const index = todos.findIndex(({ status }) => status === 'in_progress');
  const at = index >= 0 ? index : todos.findIndex(({ status }) => status === 'pending');

  return at >= 0 ? { index: at, todo: todos[at] } : undefined;
}

/**
 * How many finished steps at the start of a list fold into one "earlier steps" row: all but the
 * last 2, as Claude's Progress list does. 0 when 2 or fewer lead the list.
 */
export function foldedTodos(todos: readonly Todo[]): number {
  const leading = todos.findIndex(({ status }) => status !== 'completed');
  const finished = leading < 0 ? todos.length : leading;

  return finished > 2 ? finished - 2 : 0;
}
