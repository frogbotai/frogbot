'use client';

import { getToolName } from 'ai';
import { createContext, use } from 'react';

import { partTodos, type Todo } from './chat-todos.js';
import { TodoItems } from './todo-list.js';
import { useToolActions } from './tool-actions.js';
import { ToolCard, ToolCardLineContext, toolCardStatus } from './tool-card.js';
import { toolErrorLine } from './tool-error.js';
import type { ToolRendererProps } from './tool-registry.js';

/** Each message's Task List card, by tool call id, with the list it ends on (see `todoCards`). */
export const TodoCardsContext = createContext<ReadonlyMap<string, Todo[]> | undefined>(undefined);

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
