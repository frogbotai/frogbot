'use client';

import { getTranslation } from '@payloadcms/translations';
import { useField, useTranslation, withCondition } from '@payloadcms/ui';
import type { ClientField } from 'payload';
import { useState } from 'react';

import { OptionPill } from '../../../components/option-pill.js';
import { formatRecordDate, type RecordDateField } from '../../fields/formatRecordDate.js';
import { getOptionColor } from '../../fields/optionColor.js';
import { useRecordDateContext } from '../../fields/ViewerTime/index.client.js';
import { DateMenu, isDateMenuField } from '../List/cellEdit/DateMenu.client.js';
import { OptionMenu } from '../List/cellEdit/OptionMenu.client.js';
import { emptyText } from './emptyText.js';
import { PanelFieldLabel } from './PanelFieldLabel.client.js';

type MenuField = ClientField & {
  admin?: { placeholder?: unknown };
  label?: unknown;
  name?: string;
  options?: Array<string | { label: unknown; value: string }>;
};

/**
 * Whether a panel property edits through the list's cell menus: a single select, radio or a date
 * `DateMenu` takes. The caller checks for a custom `Field` component, which only form state knows.
 */
export function isPanelMenuField(field: ClientField): boolean {
  if (field.admin?.hidden || field.admin?.disabled) return false;

  return (
    isDateMenuField(field) ||
    field.type === 'radio' ||
    (field.type === 'select' && !(field as { hasMany?: boolean }).hasMany)
  );
}

function OptionValue({ field, value }: { field: MenuField; value: unknown }) {
  const { i18n } = useTranslation();
  const option = field.options?.find(
    (item) => (typeof item === 'string' ? item : item.value) === value,
  );

  const label =
    option === undefined || typeof option === 'string'
      ? String(value)
      : getTranslation(option.label as Record<string, string> | string, i18n) || option.value;

  const color = getOptionColor({ field, value });

  return color ? <OptionPill color={color}>{label}</OptionPill> : label;
}

function PanelMenuPropertyComponent({
  field,
  path,
  readOnly,
}: {
  field: ClientField;
  path: string;
  readOnly: boolean;
}) {
  const menuField = field as MenuField;
  const { i18n } = useTranslation();
  const dateContext = useRecordDateContext();
  const { value } = useField<unknown>({ path });
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const label = getTranslation(
    (menuField.label ?? menuField.name ?? path) as Record<string, string> | string,
    i18n,
  );

  const placeholder = emptyText(menuField, i18n);

  const id = `field-${path.replace(/\./g, '__')}`;
  const empty = value === undefined || value === null || value === '';
  const Menu = field.type === 'date' ? DateMenu : OptionMenu;

  return (
    <div className="fb-record-panel-properties__row">
      <div className="field-type fb-panel-menu-property">
        <PanelFieldLabel
          fallback={
            <label className="field-label" htmlFor={id}>
              {label}
            </label>
          }
          htmlFor={id}
          path={path}
        />
        <button
          aria-expanded={open}
          aria-haspopup={field.type === 'date' ? 'dialog' : 'listbox'}
          className="fb-panel-menu-property__value fb-slide-none"
          disabled={readOnly}
          id={id}
          onClick={() => setOpen((current) => !current)}
          ref={setAnchor}
          type="button"
        >
          {empty ? (
            <span className="fb-panel-menu-property__placeholder">{placeholder}</span>
          ) : field.type === 'date' ? (
            formatRecordDate(value, { ...dateContext, field: field as RecordDateField })?.text
          ) : (
            <OptionValue field={menuField} value={value} />
          )}
        </button>
        {open && anchor ? (
          <Menu
            cell={anchor}
            field={field}
            onDismiss={() => setOpen(false)}
            onPick={() => {
              setOpen(false);
              anchor.focus();
            }}
            path={path}
            settling={false}
          />
        ) : null}
      </div>
    </div>
  );
}

/**
 * A select, radio or date property in the record panel, edited with the same menu as its list
 * cell: the row shows the value as the cell does, and a click opens the menu under it. A field
 * whose condition fails renders nothing.
 */
export const PanelMenuProperty = withCondition(PanelMenuPropertyComponent);
