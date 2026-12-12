import { useState } from 'react';
import { createRoot } from 'react-dom/client';

import { Board, type BoardColumnState } from '../../../../packages/ui/src/board/Board';
import { BoardCard } from '../../../../packages/ui/src/board/BoardCard';

type Task = { id: string; title: string; status: string; due?: string };

const columns = [
  {
    color: 'gray' as const,
    key: 'backlog',
    kind: 'option' as const,
    label: 'Backlog',
    value: 'backlog',
  },
  { color: 'blue' as const, key: 'todo', kind: 'option' as const, label: 'To do', value: 'todo' },
  {
    color: 'yellow' as const,
    key: 'doing',
    kind: 'option' as const,
    label: 'In progress',
    value: 'doing',
  },
  {
    color: 'purple' as const,
    key: 'review',
    kind: 'option' as const,
    label: 'In review',
    value: 'review',
  },
  { color: 'green' as const, key: 'done', kind: 'option' as const, label: 'Done', value: 'done' },
  {
    color: 'red' as const,
    key: 'blocked',
    kind: 'option' as const,
    label: 'Blocked',
    value: 'blocked',
  },
];

const titles = [
  'Write the pricing FAQ',
  'Draft the onboarding email',
  'Fix the invoice rounding',
  'Review the Q3 roadmap',
  'Call the venue about catering',
  'Update the brand colors',
  'Migrate the old blog posts',
  'Plan the team offsite',
];

const counts: Record<string, number> = {
  backlog: 3,
  todo: 24,
  doing: 4,
  review: 2,
  done: 5,
  blocked: 1,
};

const tasks: Task[] = Object.entries(counts).flatMap(([status, count]) =>
  Array.from({ length: count }, (_, index) => ({
    id: `${status}-${index + 1}`,
    title: `${titles[index % titles.length]} ${index + 1}`,
    status,
    due: index % 3 === 0 ? `Dec ${10 + index}` : undefined,
  })),
);

const theme = document.documentElement.dataset.galleryTheme ?? 'light';

function Fixture() {
  const [columnState, setColumnState] = useState<BoardColumnState>({ collapsed: [], hidden: [] });

  return (
    <div
      className="fb-theme"
      data-fb-ui=""
      data-theme={theme}
      id="g"
      style={{ background: 'var(--color-bg)', color: 'var(--color-text)', padding: 16 }}
    >
      <output data-column-state hidden>
        {JSON.stringify(columnState)}
      </output>
      <Board<Task>
        columnState={columnState}
        columns={columns}
        estimateSize={64}
        getId={(task) => task.id}
        groupBy={(task) => task.status}
        onAdd={() => undefined}
        onColumnStateChange={setColumnState}
        onMove={() => undefined}
        renderCard={(task) => (
          <BoardCard id={task.id} label={task.title} onClick={() => undefined}>
            <div style={{ fontSize: 14, fontWeight: 500 }}>{task.title}</div>
            {task.due ? (
              <div style={{ color: 'var(--color-text-secondary)', fontSize: 12, marginTop: 4 }}>
                Due {task.due}
              </div>
            ) : null}
          </BoardCard>
        )}
        rows={tasks}
      />
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Fixture />);
