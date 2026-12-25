'use client';

import './PanelPickers.css';

import { getTranslation } from '@payloadcms/translations';
import {
  FieldError,
  FieldLabel,
  ReactSelect,
  type ReactSelectOption,
  useField,
  useTranslation,
} from '@payloadcms/ui';
import type { OptionObject, RadioFieldClient, SelectFieldClient } from 'payload';

import { OptionPill } from '../../../components/option-pill.js';
import CheckIcon from '../../../icons/icons/CheckIcon.js';
import { getOptionColor } from '../../fields/optionColor.js';
import { emptyText } from './emptyText.js';
import { PanelFieldLabel } from './PanelFieldLabel.client.js';

export type PanelSelectFieldProps = {
  field: RadioFieldClient | SelectFieldClient;
  path: string;
  readOnly?: boolean;
};

function toOptions(field: PanelSelectFieldProps['field']): OptionObject[] {
  return field.options.map((option) =>
    typeof option === 'string' ? { label: option, value: option } : option,
  );
}

/**
 * A select or radio property row whose options have colors: the value and every option in the
 * picker as the same `OptionPill` the board and list draw, with a check on the current option.
 * Typing filters the options and Enter picks the first match. Like Payload's select, it lists
 * only the options `filterOptions` allows and honors `admin.isClearable`; the clear button shows on
 * hover, and never on a required field.
 */
export function PanelSelectField({ field, path, readOnly = false }: PanelSelectFieldProps) {
  const { i18n } = useTranslation();
  const { disabled, selectFilterOptions, setValue, showError, value } = useField<
    null | string | string[]
  >({ path });

  const hasMany = field.type === 'select' && Boolean(field.hasMany);
  const required = Boolean(field.required);
  const id = path.replace(/\./g, '__');
  const inputId = `field-${id}-input`;

  const options: ReactSelectOption[] = toOptions(field).map((option) => ({
    label: getTranslation(option.label, i18n) || String(option.value),
    value: option.value,
  }));

  const allowed = selectFilterOptions?.map((option) =>
    typeof option === 'string' ? option : option.value,
  );

  const values = (Array.isArray(value) ? value : value ? [value] : []).map(String);
  const selected = values.map(
    (current) =>
      options.find((option) => option.value === current) ?? { label: current, value: current },
  );

  const { isClearable = true } = (field.admin as { isClearable?: boolean } | undefined) ?? {};

  return (
    <div
      className={[
        'field-type',
        'select',
        'fb-panel-select',
        hasMany && 'select--has-many',
        showError && 'error',
        readOnly && 'read-only',
      ]
        .filter(Boolean)
        .join(' ')}
      id={`field-${id}`}
    >
      <PanelFieldLabel
        fallback={
          <FieldLabel
            htmlFor={inputId}
            label={field.label}
            localized={field.localized}
            path={path}
            required={required}
          />
        }
        htmlFor={inputId}
        path={path}
      />
      <div className="field-type__wrap">
        <FieldError path={path} showError={showError} />
        <ReactSelect
          aria-invalid={showError || undefined}
          className="fb-panel-select__input"
          classNames={{ menu: () => 'fb-panel-select__menu' }}
          disabled={readOnly || disabled}
          formatOptionLabel={(option, { context }) => {
            const current = context === 'menu' && values.includes(String(option.value));

            return (
              <span className="fb-panel-select__option">
                <OptionPill color={getOptionColor({ field, value: option.value }) ?? 'gray'}>
                  {String(option.label)}
                </OptionPill>
                {current ? (
                  <CheckIcon aria-hidden className="fb-panel-select__check" size={16} />
                ) : null}
              </span>
            );
          }}
          inputId={inputId}
          isClearable={!required && isClearable}
          isMulti={hasMany}
          onChange={(next) => {
            if (hasMany) {
              const picked = Array.isArray(next) ? next : next ? [next] : [];
              setValue(picked.map((option: ReactSelectOption) => String(option.value)));

              return;
            }

            const option = Array.isArray(next) ? next[0] : next;
            setValue(option ? String((option as ReactSelectOption).value) : null);
          }}
          options={
            allowed ? options.filter((option) => allowed.includes(String(option.value))) : options
          }
          placeholder={emptyText(field, i18n)}
          showError={showError}
          value={hasMany ? selected : selected.slice(0, 1)}
        />
      </div>
    </div>
  );
}
