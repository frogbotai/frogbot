'use client';

import './workspace.css';

import {
  ToolCard,
  toolCardStatus,
  type ToolRendererProps,
} from '@frogbotai/ui/chat/tools';

import { usePolled } from './api';

type Task = {
  activity?: string;
  chat?: string;
  id: number | string;
  status: string;
  title: string;
};

function Tasks({ ids }: { ids: string[] }) {
  const query = ids
    .map((id, index) => `where[id][in][${index}]=${id}`)
    .join('&');

  const { data, error } = usePolled<{ docs: Task[] }>(
    `/tasks?${query}&sort=id&depth=0`,
    2000,
  );

  if (!data) return <p className="ws__muted">{error ?? 'Loading…'}</p>;

  return (
    <ul className="ws__tasks">
      {data.docs.map(({ activity, chat, id, status, title }) => (
        <li key={id}>
          <span className="ws__dot" data-state={status} title={status} />
          {chat ? <a href={`/agents/worker/${chat}`}>{title}</a> : title}
          <span className="ws__muted">
            {activity ?? 'Waiting for a worker'}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** The tasks a `start_tasks` call made, each with what its worker is doing right now. */
export function TasksCard({ part }: ToolRendererProps) {
  const tasks = (part.output as { tasks: { id: string }[] } | undefined)?.tasks;

  return (
    <ToolCard
      defaultOpen
      icon="check-list"
      status={toolCardStatus(part)}
      title={
        tasks
          ? `Started ${tasks.length} ${tasks.length === 1 ? 'task' : 'tasks'}`
          : 'Start tasks'
      }
    >
      {tasks ? <Tasks ids={tasks.map(({ id }) => id)} /> : part.errorText}
    </ToolCard>
  );
}
