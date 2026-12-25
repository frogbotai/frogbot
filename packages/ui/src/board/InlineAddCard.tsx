'use client';

import type { FocusEvent, KeyboardEvent, ReactNode } from 'react';
import { Fragment, useLayoutEffect, useRef } from 'react';

import PlusSignIcon from '../icons/icons/PlusSignIcon.js';

/** A required field the inline card asks for, with the control that sets it. */
export type InlineAddField = {
  /** Shown when a save is tried without it: "Choose a project". */
  error: string;
  /** The control, named after the field: a text input, or a button that opens a menu. */
  input: ReactNode;
  path: string;
  set: boolean;
};

/** Props for a card typed straight into a board column. */
export type InlineAddCardProps = {
  error?: string;
  onCancel: () => void;
  onChange: (value: string) => void;
  onOpenForm?: () => void;
  /** Saves the card; `next` is true when Enter asks for another empty card after it. */
  onSubmit: (next: boolean) => void;
  /** Required fields still missing, each with a small picker under the title. */
  pickers?: InlineAddField[];
  saving?: boolean;
  /** Set once a save was tried, so missing pickers turn red. */
  tried?: boolean;
  value: string;
};

/**
 * A temporary card with a focused title input, and a picker for each required field the column
 * and filter don't fill. Enter saves once everything is set and asks for the next card, Escape
 * or Backspace on an empty title discards, and leaving the card saves it when it can, or removes
 * it when it's empty.
 */
export function InlineAddCard({
  error,
  onCancel,
  onChange,
  onOpenForm,
  onSubmit,
  pickers = [],
  saving = false,
  tried = false,
  value,
}: InlineAddCardProps) {
  const input = useRef<HTMLInputElement>(null);
  const ready = value.trim() !== '' && pickers.every((picker) => picker.set);

  useLayoutEffect(() => {
    if (saving || error) return;

    input.current?.focus();
    input.current?.scrollIntoView({ block: 'nearest' });
  }, [error, saving]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (!event.currentTarget.contains(event.target as Node)) return;

    if (event.key === 'Escape') {
      event.preventDefault();
      onCancel();
    } else if (event.key === 'Enter') {
      const button = event.target instanceof HTMLButtonElement && event.target;

      if (button && !(ready && button.hasAttribute('aria-haspopup'))) return;
      event.preventDefault();

      if (!value.trim() && event.target === input.current) onCancel();
      else onSubmit(true);
    } else if (event.key === 'Backspace' && event.target === input.current && !value) {
      event.preventDefault();
      onCancel();
    }
  };

  const onBlur = (event: FocusEvent<HTMLDivElement>) => {
    if (saving || error || event.currentTarget.contains(event.relatedTarget)) return;
    if (event.currentTarget.querySelector('[aria-expanded="true"]')) return;

    if (ready) onSubmit(false);
    else if (!value.trim()) onCancel();
  };

  const missing = tried ? pickers.filter((picker) => !picker.set) : [];

  return (
    <div
      aria-busy={saving}
      className={`frog-board__inline frog-board__card${error || missing.length ? ' frog-board__inline--error' : ''}`}
      onBlur={onBlur}
      onKeyDown={onKeyDown}
      tabIndex={-1}
    >
      <input
        aria-invalid={Boolean(error)}
        aria-label="Card title"
        className="frog-board__inline-input"
        onChange={(event) => onChange(event.target.value)}
        placeholder="Write a title"
        readOnly={saving}
        ref={input}
        value={value}
      />
      {pickers.length ? (
        <div className="frog-board__pickers">
          {pickers.map((picker) => (
            <Fragment key={picker.path}>{picker.input}</Fragment>
          ))}
        </div>
      ) : null}
      {missing.length ? (
        <div className="frog-board__inline-error" role="alert">
          {missing.map((picker) => (
            <span key={picker.path}>{picker.error}</span>
          ))}
        </div>
      ) : null}
      {error ? (
        <div className="frog-board__inline-error" role="alert">
          <span>{error}</span>
          <span className="frog-board__inline-actions">
            {onOpenForm ? (
              <button
                className="frog-board__inline-action fb-slide-up-1"
                onClick={onOpenForm}
                type="button"
              >
                Open form
              </button>
            ) : null}
            <button
              className="frog-board__inline-action fb-slide-up-1"
              onClick={onCancel}
              type="button"
            >
              Discard
            </button>
          </span>
        </div>
      ) : (
        <div className="frog-board__inline-hint">Enter to add another · Esc to cancel</div>
      )}
    </div>
  );
}

/** The "+ Add" control at the foot of a board column. */
export function BoardAddButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      aria-label={`Add a card to ${label}`}
      className="frog-board__add fb-slide-up-1"
      onClick={onClick}
      type="button"
    >
      <PlusSignIcon aria-hidden size={16} />
      Add
    </button>
  );
}
