'use client';

import { type KeyboardEvent, type Ref, useEffect, useId, useRef, useState } from 'react';

import CheckIcon from '../icons/icons/CheckIcon.js';
import ChevronDownIcon from '../icons/icons/ChevronDownIcon.js';
import { type Todo, todoSummary } from './chat-todos.js';

const STATUS_TEXT: Record<Todo['status'], string> = {
  completed: 'completed',
  in_progress: 'in progress',
  pending: 'pending',
};

function TodoMark({ running, status }: { running: boolean; status: Todo['status'] }) {
  return (
    <span
      aria-hidden="true"
      className={`fb-todo-tool__status fb-todo-tool__status--${status}${
        status === 'in_progress' && !running ? ' fb-todo-tool__status--idle' : ''
      }`}
    >
      {status === 'completed' && <CheckIcon className="fb-todo-tool__check" strokeWidth={2} />}
      {status === 'in_progress' && running && (
        <span className="fb-glow-spinner">
          <span className="fb-glow-spinner__ring" />
        </span>
      )}
    </span>
  );
}

function keyed(todos: readonly Todo[]) {
  const seen = new Map<string, number>();

  return todos.map((todo) => {
    const count = seen.get(todo.content) ?? 0;
    seen.set(todo.content, count + 1);

    return { key: `${todo.content}\u0000${count}`, todo };
  });
}

/** Every task with its status, one labelled item each. */
export function TodoItems({
  id,
  listRef,
  running,
  todos,
}: {
  id?: string;
  listRef?: Ref<HTMLUListElement>;
  running: boolean;
  todos: readonly Todo[];
}) {
  return (
    <ul className="fb-todo-tool__items" id={id} ref={listRef}>
      {keyed(todos).map(({ key, todo }) => (
        <li
          aria-label={`${todo.content}, ${STATUS_TEXT[todo.status]}`}
          className="fb-todo-tool__item"
          data-status={todo.status}
          dir="auto"
          key={key}
        >
          <TodoMark running={running} status={todo.status} />
          <span
            className={
              todo.status === 'completed'
                ? 'fb-todo-tool__content fb-todo-tool__content--completed'
                : 'fb-todo-tool__content'
            }
          >
            {todo.content}
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * A plan as one collapsible line, "1 of 3 done · Checking the preview", that opens to every task.
 * It is the row above the composer and, closed, a finished plan's line in the conversation.
 */
export function TodoRow({ running, todos }: { running: boolean; todos: readonly Todo[] }) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const { current, done, total } = todoSummary(todos);
  const currentIndex = current ? todos.indexOf(current) : -1;

  useEffect(() => {
    if (!open || currentIndex < 0) return;
    list.current?.children[currentIndex]?.scrollIntoView?.({ block: 'nearest' });
  }, [open, currentIndex]);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || !open) return;
    event.stopPropagation();
    setOpen(false);
    button.current?.focus();
  };

  return (
    <div className="fb-todo-row" data-open={open || undefined} onKeyDown={onKeyDown}>
      <button
        aria-controls={listId}
        aria-expanded={open}
        className="fb-todo-row__summary fb-slide-right-1"
        onClick={() => setOpen(!open)}
        ref={button}
        type="button"
      >
        <TodoMark running={running} status={current?.status ?? 'completed'} />
        <span className="fb-todo-row__text" dir="auto">
          <span aria-live="polite">
            {done} of {total} done
          </span>
          {current && (
            <span className="fb-todo-row__current">
              <span aria-hidden="true"> · </span>
              {current.content}
            </span>
          )}
        </span>
        <ChevronDownIcon aria-hidden className="fb-todo-row__chevron" />
      </button>
      <div className="fb-todo-row__list" hidden={!open}>
        <TodoItems id={listId} listRef={list} running={running} todos={todos} />
      </div>
    </div>
  );
}
