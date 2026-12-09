'use client';

import { getTranslation } from '@payloadcms/translations';
import { useField, useTranslation } from '@payloadcms/ui';
import type { ClientField } from 'payload';
import { useState } from 'react';

import { OptionPill } from '../../../components/option-pill.js';
import { formatRecordDate, type RecordDateField } from '../../fields/formatRecordDate.js';
import { getOptionColor } from '../../fields/optionColor.js';
import { useRecordDateContext } from '../../fields/ViewerTime/index.client.js';
import { DateMenu } from './cellEdit/DateMenu.client.js';
import { isOptionField, OptionMenu } from './cellEdit/OptionMenu.client.js';

type PickerField = ClientField & {
  label?: unknown;
  name?: string;
  options?: Array<string | { label: unknown; value: string }>;
};

const baseClass = 'fb-list-add';

function fieldLabel(field: PickerField, path: string, i18n: Parameters<typeof getTranslation>[1]) {
  return getTranslation(
    (field.label ?? field.name ?? path) as Record<string, string> | string,
    i18n,
  );
}

function optionLabel(
  field: PickerField,
  value: unknown,
  i18n: Parameters<typeof getTranslation>[1],
) {
  const option = field.options?.find(
    (item) => (typeof item === 'string' ? item : item.value) === value,
  );

  if (option === undefined || typeof option === 'string') return undefined;

  return getTranslation(option.label as Record<string, string> | string, i18n) || option.value;
}

/**
 * A required field the add row fills in place, with the list cell's own menu or a plain input: a
 * Project picker on a task, for example. The value lives in the add row's form.
 */
export function InlineAddPicker({
  field,
  invalid,
  path,
}: {
  field: ClientField;
  /** Enter was pressed while it was empty. */
  invalid: boolean;
  path: string;
}) {
  const pickerField = field as PickerField;
  const { i18n } = useTranslation();
  const dateContext = useRecordDateContext();
  const { setValue, value } = useField<unknown>({ path });
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<string>();
  const label = fieldLabel(pickerField, path, i18n);
  const empty = value === undefined || value === null || value === '';
  const menu = isOptionField(field) ? 'option' : field.type === 'date' ? 'date' : undefined;

  if (!menu) {
    return (
      <input
        aria-invalid={invalid && empty}
        aria-label={label}
        className={`${baseClass}__picker ${baseClass}__picker--input`}
        data-picker={path}
        onChange={(event) =>
          setValue(
            field.type === 'number'
              ? event.target.value === ''
                ? null
                : Number(event.target.value)
              : event.target.value,
          )
        }
        placeholder={label}
        type={field.type === 'number' ? 'number' : field.type === 'email' ? 'email' : 'text'}
        value={empty ? '' : String(value)}
      />
    );
  }

  const color = menu === 'option' && !empty ? getOptionColor({ field, value }) : undefined;
  const text = empty
    ? label
    : menu === 'date'
      ? (formatRecordDate(value, { ...dateContext, field: pickerField as RecordDateField })?.text ??
        '')
      : (optionLabel(pickerField, value, i18n) ?? picked ?? String(value));

  const Menu = menu === 'date' ? DateMenu : OptionMenu;

  return (
    <>
      <button
        aria-expanded={open}
        aria-haspopup={menu === 'date' ? 'dialog' : 'listbox'}
        aria-label={empty ? `Choose ${label.toLowerCase()}` : `${label}: ${text}`}
        className={`${baseClass}__picker fb-slide-none${empty ? ` ${baseClass}__picker--empty` : ''}`}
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
          onDismiss={() => setOpen(false)}
          onPick={(_done: unknown, choice?: { label: string }) => {
            if (choice) setPicked(choice.label);
            setOpen(false);
            anchor.focus();
          }}
          path={path}
          settling={false}
        />
      ) : null}
    </>
  );
}
