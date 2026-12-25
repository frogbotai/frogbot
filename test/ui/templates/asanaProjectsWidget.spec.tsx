import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { ProjectsWidget } from '../../../templates/asana/src/components/ProjectsWidget.js';

type Doc = Record<string, unknown> & { createdAt: string; id: number };

type Where = Record<string, unknown>;

type Query = {
  collection: string;
  limit?: number;
  pagination?: boolean;
  sort?: string;
  where?: Where;
};

function matches(doc: Doc, where: Where | undefined): boolean {
  if (!where) return true;

  return Object.entries(where).every(([key, condition]) => {
    if (key === 'and') return (condition as Where[]).every((part) => matches(doc, part));
    if (key === 'or') return (condition as Where[]).some((part) => matches(doc, part));

    const value = doc[key];

    return Object.entries(condition as Where).every(([operator, operand]) => {
      if (operator === 'equals') return value === operand;
      if (operator === 'not_equals') return value !== operand;
      if (operator === 'exists') return (value !== undefined && value !== null) === operand;
      if (operator === 'in') return (operand as unknown[]).includes(value);
      if (operator === 'not_in') return !(operand as unknown[]).includes(value);
      throw new Error(`unsupported operator ${operator}`);
    });
  });
}

function db(collections: Record<string, Doc[]>) {
  const query = ({ collection, where }: Query) =>
    (collections[collection] ?? []).filter((doc) => matches(doc, where));

  return {
    count: (args: Query) => Promise.resolve({ totalDocs: query(args).length }),
    find: (args: Query) => {
      const key = args.sort ?? '-createdAt';
      const field = key.replace(/^-/, '');
      const direction = key.startsWith('-') ? -1 : 1;
      const docs = query(args).sort(
        (a, b) => String(a[field]).localeCompare(String(b[field])) * direction,
      );

      return Promise.resolve({
        docs: args.pagination === false ? docs : docs.slice(0, args.limit ?? 10),
      });
    },
  };
}

function props(collections: Record<string, Doc[]>) {
  return {
    permissions: { collections: { projects: { create: true } } },
    req: { frogbot: db(collections) },
  } as unknown as Parameters<typeof ProjectsWidget>[0];
}

const at = (n: number) => new Date(Date.UTC(2026, 0, 1) + n * 60_000).toISOString();

const task = (id: number, project: number, completed: boolean | null): Doc => ({
  id,
  completed,
  createdAt: at(id),
  project,
});

const titles = () =>
  screen.getAllByRole('listitem').map((item) => item.querySelector('.fb-list__title')?.textContent);

describe('asana ProjectsWidget', () => {
  it('counts open tasks however many done tasks there are', async () => {
    const projects: Doc[] = [
      { id: 1, key: 'WEB', name: 'Website', createdAt: at(0) },
      { id: 2, key: 'SUP', name: 'Support', createdAt: at(0) },
    ];

    const tasks: Doc[] = [
      ...Array.from({ length: 5 }, (_, i) => task(i + 1, 2, i === 0 ? null : false)),
      ...Array.from({ length: 1000 }, (_, i) => task(i + 100, 1, true)),
    ];

    render(await ProjectsWidget(props({ projects, tasks })));

    const support = screen.getByText('Support').closest('li')!;

    expect(support.textContent).toContain('5 open');
    expect(titles()).toEqual(['Support', 'Website']);
    expect(screen.getByLabelText('1000 of 1000 tasks done')).toBeTruthy();
    expect(screen.getByLabelText('0 of 5 tasks done')).toBeTruthy();
  });

  it('lists the project with the most open tasks even past the first 100 by name', async () => {
    const projects: Doc[] = Array.from({ length: 101 }, (_, i) => ({
      id: i + 1,
      key: `P${i}`,
      name: i === 100 ? 'Zeta launch' : `Project ${String(i).padStart(3, '0')}`,
      createdAt: at(i),
    }));

    const tasks = Array.from({ length: 9 }, (_, i) => task(i + 1, 101, false));

    render(await ProjectsWidget(props({ projects, tasks })));

    expect(titles()).toEqual([
      'Zeta launch',
      'Project 000',
      'Project 001',
      'Project 002',
      'Project 003',
      'Project 004',
    ]);
  });

  it('sorts by open count, shows at most 6 and fills up with idle projects by name', async () => {
    const projects: Doc[] = Array.from({ length: 8 }, (_, i) => ({
      id: i + 1,
      key: `K${i}`,
      name: `Proj ${String.fromCharCode(65 + i)}`,
      createdAt: at(i),
    }));

    const tasks: Doc[] = [];

    for (let project = 2; project <= 8; project++) {
      for (let n = 0; n < project; n++) tasks.push(task(tasks.length + 1, project, false));
    }

    render(await ProjectsWidget(props({ projects, tasks })));

    expect(titles()).toEqual(['Proj H', 'Proj G', 'Proj F', 'Proj E', 'Proj D', 'Proj C']);
  });

  it('shows the empty state with no projects', async () => {
    render(await ProjectsWidget(props({ projects: [], tasks: [] })));

    expect(screen.getByText('No projects yet')).toBeTruthy();
    expect(screen.getByText('New project')).toBeTruthy();
  });
});
