'use client';

import { getToolName } from 'ai';

import { isFinishedPlan, partTodos, todoSummary } from './chat-todos.js';
import { TodoItems, TodoRow } from './todo-row.js';
import { useToolActions } from './tool-actions.js';
import { ToolCard, toolCardStatus } from './tool-card.js';
import type { ToolRendererProps } from './tool-registry.js';

/**
 * A to-do call. The chat shows the current list once, above the composer, so a call is a line
 * that opens to its own snapshot; a failed call shows only its error, and the write that finishes
 * a plan is that plan's closed summary line.
 */
export function TodoToolRender({ part }: ToolRendererProps) {
  const actions = useToolActions();
  const todos = partTodos(part);

  if (isFinishedPlan(part)) return <TodoRow running={false} todos={todos} />;

  const status = toolCardStatus(part, actions?.aborted);
  const failed = part.state === 'output-error' || part.state === 'output-denied';
  const { done, total } = todoSummary(todos);

  return (
    <ToolCard
      data-part="tool"
      icon="check-list"
      status={status}
      title={actions?.toolLabels?.[getToolName(part)] ?? 'Task List'}
      subtitle={
        part.state === 'output-error'
          ? part.errorText
          : failed || status === 'running'
            ? undefined
            : `${done} of ${total} done`
      }
    >
      {!failed && todos.length > 0 && <TodoItems running={false} todos={todos} />}
    </ToolCard>
  );
}
