'use client';

import { getToolName, type UIMessage } from 'ai';
import { createContext, use, useMemo, useRef } from 'react';

import { partTodos, type Todo, todoCards } from './chat-todos.js';
import { TodoItems } from './todo-list.js';
import { useToolActions } from './tool-actions.js';
import { ToolCard, ToolCardLineContext, toolCardStatus } from './tool-card.js';
import { toolErrorLine } from './tool-error.js';
import type { ToolRendererProps } from './tool-registry.js';

/** Each message's Task List card, by tool call id, with the list it ends on (see `todoCards`). */
export const TodoCardsContext = createContext<ReadonlyMap<string, Todo[]> | undefined>(undefined);

function sameCards(a: ReadonlyMap<string, Todo[]>, b: ReadonlyMap<string, Todo[]>) {
  return (
    a.size === b.size &&
    [...a].every(([id, todos]) => {
      const other = b.get(id);

      return (
        other?.length === todos.length &&
        todos.every(
          ({ content, status }, index) =>
            content === other[index].content && status === other[index].status,
        )
      );
    })
  );
}

/** `todoCards` of the chat's messages, the same map until a card or its list changes. */
export function useTodoCards(messages: readonly UIMessage[]): ReadonlyMap<string, Todo[]> {
  const next = useMemo(() => todoCards(messages), [messages]);
  const cards = useRef(next);

  if (cards.current !== next && !sameCards(cards.current, next)) cards.current = next;

  return cards.current;
}

/**
 * A to-do call as the Task List card, closed, opening to its list. A message's card shows the list
 * the message ends on; its other calls show their own snapshot, and a failed call only its error.
 * Inside a folded run it is a step line titled with the tool's label.
 */
export function TodoToolRender({ part }: ToolRendererProps) {
  const actions = useToolActions();
  const line = use(ToolCardLineContext);
  const card = use(TodoCardsContext)?.get(part.toolCallId);
  const failed = part.state === 'output-error' || part.state === 'output-denied';
  const todos = card ?? partTodos(part);

  return (
    <ToolCard
      data-part="tool"
      icon="check-list"
      status={toolCardStatus(part, actions?.aborted)}
      subtitle={
        part.state === 'output-error'
          ? toolErrorLine(part.errorText)
          : failed || todos.length === 0
            ? undefined
            : `${todos.length} ${todos.length === 1 ? 'step' : 'steps'}`
      }
      title={line ? (actions?.toolLabels?.[getToolName(part)] ?? 'Task List') : 'Task List'}
    >
      {!failed && todos.length > 0 && <TodoItems todos={todos} />}
    </ToolCard>
  );
}
