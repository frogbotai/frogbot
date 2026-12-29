'use client';

import { createContext, use, useEffect, useMemo, useRef, useState } from 'react';

import { GlowSpinner } from '../components/glow-spinner.js';
import CheckIcon from '../icons/icons/CheckIcon.js';
import ChevronDownIcon from '../icons/icons/ChevronDownIcon.js';
import ChevronUpIcon from '../icons/icons/ChevronUpIcon.js';
import { activeTodo, foldedTodos, type Todo } from './chat-todos.js';
import { ToolCard } from './tool-card.js';

/** What a chat remembers about its to-do lists while it is open. */
export type TodoView = {
  /** Whether the card pinned above the composer is open. */
  open: boolean;
  /** Whether the finished steps that lead a long list are shown. */
  unfolded: boolean;
  set: (change: Partial<Pick<TodoView, 'open' | 'unfolded'>>) => void;
  /** Drops what a chat key remembered, as when a new chat starts under the same key. */
  forget: (chatKey: string) => void;
  /** Moves what a chat key remembered to another, as when a new chat gets its id. */
  move: (from: string, to: string) => void;
};

/** The active chat's to-do view, shared by its pinned card and its Task List cards. */
export const TodoViewContext = createContext<TodoView | undefined>(undefined);

/** Remembers a {@link TodoView} per chat key for as long as the chat component lives. */
export function useTodoViews(chatKey: string): TodoView {
  const [views, setViews] = useState<Record<string, { open?: boolean; unfolded?: boolean }>>({});
  const view = views[chatKey];

  return useMemo<TodoView>(
    () => ({
      open: view?.open ?? false,
      unfolded: view?.unfolded ?? false,
      set: (change) =>
        setViews((current) => ({ ...current, [chatKey]: { ...current[chatKey], ...change } })),
      forget: (key) =>
        setViews((current) => {
          if (!(key in current)) return current;
          const { [key]: _forgotten, ...rest } = current;

          return rest;
        }),
      move: (from, to) =>
        setViews((current) => {
          if (!(from in current)) return current;
          const { [from]: moved, ...rest } = current;

          return { ...rest, [to]: moved };
        }),
    }),
    [chatKey, view],
  );
}

const STATUS_TEXT: Record<Todo['status'], string> = {
  completed: 'completed',
  in_progress: 'in progress',
  pending: 'pending',
};

function keyed(todos: readonly Todo[]) {
  const seen = new Map<string, number>();

  return todos.map((todo, index) => {
    const count = seen.get(todo.content) ?? 0;
    seen.set(todo.content, count + 1);

    return { index, key: `${todo.content}\u0000${count}`, todo };
  });
}

/**
 * A to-do list: a spinner on the step in progress, green checks on finished steps and empty circles
 * on the rest, with the active step in bold. More than 2 finished steps at the start fold into one
 * "N earlier steps" row.
 */
export function TodoItems({ todos }: { todos: readonly Todo[] }) {
  const view = use(TodoViewContext);
  const [localUnfolded, setLocalUnfolded] = useState(false);
  const unfolded = view ? view.unfolded : localUnfolded;
  const setUnfolded = (next: boolean) =>
    view ? view.set({ unfolded: next }) : setLocalUnfolded(next);

  const folded = foldedTodos(todos);
  const active = activeTodo(todos)?.index;
  const shown = keyed(todos).filter(({ index }) => unfolded || index >= folded);

  return (
    <div className="fb-todo-tool__list">
      {folded > 0 && (
        <button
          aria-expanded={unfolded}
          className="fb-todo-tool__fold fb-slide-right-1"
          onClick={() => setUnfolded(!unfolded)}
          type="button"
        >
          {unfolded ? 'Hide earlier steps' : `${folded} earlier ${folded === 1 ? 'step' : 'steps'}`}
          {unfolded ? (
            <ChevronUpIcon aria-hidden className="fb-todo-tool__fold-chevron" />
          ) : (
            <ChevronDownIcon aria-hidden className="fb-todo-tool__fold-chevron" />
          )}
        </button>
      )}
      <ul className="fb-todo-tool__items">
        {shown.map(({ index, key, todo }) => (
          <li
            aria-label={`${todo.content}, ${STATUS_TEXT[todo.status]}`}
            className="fb-todo-tool__item"
            data-active={index === active || undefined}
            data-status={todo.status}
            dir="auto"
            key={key}
          >
            <span
              aria-hidden="true"
              className={`fb-todo-tool__status fb-todo-tool__status--${todo.status}`}
            >
              {todo.status === 'completed' && (
                <CheckIcon className="fb-todo-tool__check" strokeWidth={2} />
              )}
              {todo.status === 'in_progress' && <GlowSpinner />}
            </span>
            <span className="fb-todo-tool__content">{todo.content}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * The plan pinned above the composer while a turn runs: the Task List card with the active step as
 * its title and "n of total" beside it, closed until opened.
 */
export function PinnedTodos({ todos }: { todos: readonly Todo[] }) {
  const view = use(TodoViewContext);
  const [localOpen, setLocalOpen] = useState(false);
  const open = view ? view.open : localOpen;
  const body = useRef<HTMLDivElement>(null);
  const active = activeTodo(todos);
  const activeIndex = active?.index;

  useEffect(() => {
    if (!open || activeIndex === undefined) return;
    body.current?.querySelector('[data-active]')?.scrollIntoView?.({ block: 'nearest' });
  }, [open, activeIndex]);

  if (!active) return null;

  return (
    <ToolCard
      className="fb-todo-pinned"
      data-part="todo-pinned"
      icon="check-list"
      onOpenChange={(next) => (view ? view.set({ open: next }) : setLocalOpen(next))}
      open={open}
      status="running"
      subtitle={`${active.index + 1} of ${todos.length}`}
      title={<span dir="auto">{active.todo.content}</span>}
    >
      <div className="fb-todo-pinned__body" ref={body}>
        <TodoItems todos={todos} />
      </div>
    </ToolCard>
  );
}
