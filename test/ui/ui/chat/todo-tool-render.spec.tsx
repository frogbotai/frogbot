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
  ])('draws %s as a closed card that opens to its snapshot', (toolName, values) => {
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

    expect(screen.getByText('1 of 3 done')).toBeTruthy();
    expect(screen.queryByText('Plan work')).toBeNull();

    fireEvent.click(document.querySelector('.fb-tool-card__header')!);

    expect(screen.getByText('Plan work').className).toContain('completed');
    expect(screen.getByLabelText('Ship work, in progress')).toBeTruthy();
    expect(document.querySelectorAll('.fb-glow-spinner')).toHaveLength(0);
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

  it('draws the write that finishes a plan as the closed plan line', () => {
    render(
      <TodoToolRender part={write(todos.map((todo) => ({ ...todo, status: 'completed' })))} />,
    );

    const button = screen.getByRole('button', { name: '3 of 3 done' });

    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(document.querySelector('.fb-tool-card')).toBeNull();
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

    expect(screen.getByText('0 of 0 done')).toBeTruthy();
    expect(document.querySelector('.fb-tool-card__chevron')).toBeNull();
  });
});
