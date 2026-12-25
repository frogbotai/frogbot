'use client';

import './InlineAddPicker.css';

import { getTranslation } from '@payloadcms/translations';
import { useTranslation } from '@payloadcms/ui';
import type { ClientField } from 'payload';
import { useEffect, useState } from 'react';

import { OptionPill } from '../../../components/option-pill.js';
import { formatRecordDate, type RecordDateField } from '../../fields/formatRecordDate.js';
import { isEmptyValue } from '../../fields/kind.js';
import { getOptionColor } from '../../fields/optionColor.js';
import { useRecordDateContext } from '../../fields/ViewerTime/index.client.js';
import { menuKind } from '../List/cellEdit/cellEditorState.js';
import { DateMenu } from '../List/cellEdit/DateMenu.client.js';
import { OptionMenu } from '../List/cellEdit/OptionMenu.client.js';

/** A value picked for a field, with the label of the option or related record it names. */
export type InlineAddPick = { label?: string; value: unknown };

const baseClass = 'fb-inline-add__picker';

function fieldLabel(field: ClientField, path: string, i18n: Parameters<typeof getTranslation>[1]) {
  const { label, name } = field as { label?: Record<string, string> | string; name?: string };

  return getTranslation(label ?? name ?? path, i18n);
}

function useReturnFocus(button: HTMLButtonElement | null, open: boolean) {
  useEffect(() => {
    if (!open) return;

    return () => {
      if (document.activeElement === document.body) button?.focus();
    };
  }, [button, open]);
}

/**
 * A required field that a new list row or board card fills in place, with the list cell's own menu
 * or a plain input: a Project picker on a task, for example.
 */
export function InlineAddPicker({
  field,
  invalid,
  onPick,
  path,
  pick,
}: {
  field: ClientField;
  /** A save was tried while it was empty. */
  invalid: boolean;
  onPick: (pick: InlineAddPick) => void;
  path: string;
  pick?: InlineAddPick;
}) {
  const { i18n } = useTranslation();
  const dateContext = useRecordDateContext();
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);

  useReturnFocus(anchor, open);

  const label = fieldLabel(field, path, i18n);
  const value = pick?.value;
  const empty = isEmptyValue(value);
  const menu = menuKind(field);

  if (!menu) {
    return (
      <input
        aria-invalid={invalid && empty}
        aria-label={label}
        className={`${baseClass} ${baseClass}--input`}
        data-picker={path}
        onChange={(event) => {
          const typed = event.target.value || null;

          onPick({ value: typed && field.type === 'number' ? Number(typed) : typed });
        }}
        placeholder={label}
        type={field.type === 'number' ? 'number' : field.type === 'email' ? 'email' : 'text'}
        value={empty ? '' : String(value)}
      />
    );
  }

  const color = menu === 'option' && !empty ? getOptionColor({ field, value }) : undefined;
  const shown =
    menu === 'date'
      ? formatRecordDate(value, { ...dateContext, field: field as RecordDateField })?.text
      : pick?.label;

  const text = empty ? label : shown;
  const Menu = menu === 'date' ? DateMenu : OptionMenu;

  return (
    <>
      <button
        aria-expanded={open}
        aria-haspopup={menu === 'date' ? 'dialog' : 'listbox'}
        aria-label={empty ? `Choose ${label.toLowerCase()}` : `${label}: ${text}`}
        className={`${baseClass} fb-slide-none${empty ? ` ${baseClass}--empty` : ''}`}
        data-invalid={invalid && empty ? '' : undefined}
        data-picker={path}
        onClick={() => setOpen((current) => !current)}
        ref={setAnchor}
        type="button"
      >
        {color ? <OptionPill color={color}>{text}</OptionPill> : text}
      </button>
      {open && anchor ? (
        <Menu
          cell={anchor}
          field={field}
          onChange={(value: unknown, label?: string) => onPick({ label, value })}
          onDismiss={() => setOpen(false)}
          onPick={() => setOpen(false)}
          path={path}
          settling={false}
          value={value}
        />
      ) : null}
    </>
  );
}
