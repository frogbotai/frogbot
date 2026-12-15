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

/**
 * The chat's current to-do list: the latest finished `write_todos` input or `read_todos` output in
 * `messages`. `saved`, the chat document's `todos`, counts only while there are no messages, so an
 * edit that drops every write leaves no list. Streaming, failed and denied calls never change it.
 */
export function todoList({
  messages,
  saved,
}: {
  messages: readonly UIMessage[];
  saved?: readonly unknown[] | null;
}): Todo[] {
  if (messages.length === 0) return todosOf(saved) ?? [];

  for (let m = messages.length - 1; m >= 0; m--) {
    const { parts } = messages[m];

    for (let p = parts.length - 1; p >= 0; p--) {
      const part = parts[p];
      const todos = isToolUIPart(part) ? savedTodos(part) : undefined;
      if (todos) return todos;
    }
  }

  return [];
}

/** Whether a list has tasks and every one is completed. */
export function isFinished(todos: readonly Todo[]): boolean {
  return todos.length > 0 && todos.every(({ status }) => status === 'completed');
}

/** Whether a call is the finished write that completes a plan, which keeps its own row. */
export function isFinishedPlan(part: ToolPartValue): boolean {
  return (
    part.state === 'output-available' &&
    getToolName(part) === 'write_todos' &&
    isFinished(savedTodos(part) ?? [])
  );
}

/** How many tasks are done, of how many, and the task to name: in progress, else next pending. */
export function todoSummary(todos: readonly Todo[]): {
  done: number;
  total: number;
  current?: Todo;
} {
  return {
    done: todos.filter(({ status }) => status === 'completed').length,
    total: todos.length,
    current:
      todos.find(({ status }) => status === 'in_progress') ??
      todos.find(({ status }) => status === 'pending'),
  };
}
