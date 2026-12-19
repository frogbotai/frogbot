import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { TodoToolRender } from '../../../../packages/ui/src/exports/chat-tools';

const todos = [
  { content: 'Plan work', status: 'completed' as const },
  { content: 'Ship work', status: 'in_progress' as const },
  { content: 'Review work', status: 'pending' as const },
];

const write = (list: { content: string; status: string }[]) => ({
  type: 'dynamic-tool' as const,
  toolName: 'write_todos',
  toolCallId: '1',
  state: 'output-available' as const,
  input: { todos: list },
  output: undefined,
});

describe('TodoToolRender', () => {
  it.each([
    ['write_todos', { input: { todos }, output: undefined }],
    ['read_todos', { input: {}, output: todos }],
  ])('draws %s as a closed Task List card that opens to its snapshot', (toolName, values) => {
    render(
      <TodoToolRender
        part={{
          type: 'dynamic-tool',
          toolName,
          toolCallId: '1',
          state: 'output-available',
          ...values,
        }}
      />,
    );

    expect(screen.getByText('Task List')).toBeTruthy();
    expect(screen.getByText('3 steps')).toBeTruthy();
    expect(screen.queryByText('Plan work')).toBeNull();

    fireEvent.click(document.querySelector('.fb-tool-card__header')!);

    expect(screen.getByLabelText('Plan work, completed').getAttribute('data-status')).toBe(
      'completed',
    );
    expect(screen.getByLabelText('Ship work, in progress').hasAttribute('data-active')).toBe(true);
    expect(document.querySelectorAll('.fb-todo-tool__items .fb-glow-spinner')).toHaveLength(1);
  });

  it('keeps each task row when the list reorders', () => {
    const { rerender } = render(<TodoToolRender part={write(todos)} />);
    fireEvent.click(document.querySelector('.fb-tool-card__header')!);
    const row = screen.getByText('Ship work').parentElement;

    rerender(<TodoToolRender part={write([todos[1], todos[0], todos[2]])} />);

    expect(screen.getByText('Ship work').parentElement).toBe(row);
  });

  it('renders duplicate task names', () => {
    render(
      <TodoToolRender part={write([...todos, { content: 'Ship work', status: 'pending' }])} />,
    );

    fireEvent.click(document.querySelector('.fb-tool-card__header')!);

    expect(screen.getAllByText('Ship work')).toHaveLength(2);
  });

  it('folds a long list without a chat, on its own', () => {
    render(
      <TodoToolRender
        part={write(
          Array.from({ length: 5 }, (_, index) => ({
            content: `Step ${index + 1}`,
            status: index < 4 ? 'completed' : 'in_progress',
          })),
        )}
      />,
    );

    fireEvent.click(document.querySelector('.fb-tool-card__header')!);
    fireEvent.click(screen.getByRole('button', { name: '2 earlier steps' }));

    expect(screen.getByRole('button', { name: 'Hide earlier steps' })).toBeTruthy();
    expect(screen.getAllByRole('listitem')).toHaveLength(5);
  });

  it('renders an empty task list', () => {
    render(
      <TodoToolRender
        part={{
          type: 'dynamic-tool',
          toolName: 'read_todos',
          toolCallId: '1',
          state: 'output-available',
          input: {},
          output: [],
        }}
      />,
    );

    expect(screen.getByText('Task List')).toBeTruthy();
    expect(document.querySelector('.fb-tool-card__chevron')).toBeNull();
  });
});
