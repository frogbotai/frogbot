'use client';

import '../inputGroup.css';
import './index.css';

import { DefaultCell, useTranslation, withCondition } from '@payloadcms/ui';
import type { PercentKind } from 'frogbot/fields';
import { formatPercent } from 'frogbot/fields';
import type { ClientField, DefaultCellComponentProps, NumberFieldClientProps } from 'payload';

import { Input } from '../../../components/input.js';
import { getFieldKind, isEmptyKindValue, isKindReadOnly } from '../kind.js';
import { KindFieldLayout } from '../KindFieldLayout/index.client.js';
import { useParsedInput } from '../KindFieldLayout/useParsedInput.js';
import { ReadOnlyValue } from '../ReadOnly/ReadOnlyValue.client.js';
import { parsePercentInput, percentToInput } from './percentInput.js';

const percentMessage = 'Enter a percentage such as 42.5.';

function getPercentPrecision(field: ClientField): number | undefined {
  return ((getFieldKind(field) ?? {}) as Partial<PercentKind>).precision;
}

export function PercentCell(props: DefaultCellComponentProps) {
  const { cellData, field } = props;
  const { i18n } = useTranslation();

  if (isEmptyKindValue(cellData)) return null;

  if (typeof cellData !== 'number' || !Number.isFinite(cellData)) return <DefaultCell {...props} />;

  return (
    <DefaultCell
      {...props}
      cellData={formatPercent({
        value: cellData,
        precision: getPercentPrecision(field),
        locale: i18n.language,
      })}
    />
  );
}

function PercentFieldComponent(props: NumberFieldClientProps) {
  const { field } = props;
  const readOnly = isKindReadOnly(props);

  const { i18n } = useTranslation();

  const {
    customComponents,
    disabled,
    errorMessage,
    onBlur,
    onChange,
    path,
    showError,
    text,
    value,
  } = useParsedInput({
    format: percentToInput,
    message: percentMessage,
    parse: parsePercentInput,
    props,
  });

  return (
    <KindFieldLayout
      base="number"
      className="percent-field"
      customComponents={customComponents}
      errorMessage={errorMessage}
      field={field}
      path={path}
      readOnly={readOnly || disabled}
      showError={showError}
    >
      {readOnly ? (
        <ReadOnlyValue className="percent-field__value">
          {formatPercent({
            value,
            precision: getPercentPrecision(field as ClientField),
            locale: i18n.language,
          })}
        </ReadOnlyValue>
      ) : (
        <div className="fb-input-group">
          <Input
            disabled={disabled}
            id={`field-${path.replace(/\./g, '__')}`}
            inputMode="decimal"
            name={path}
            onBlur={onBlur}
            onChange={onChange}
            type="text"
            value={text}
          />
          <span className="fb-input-group__addon percent-field__suffix">%</span>
        </div>
      )}
    </KindFieldLayout>
  );
}

export const PercentField = withCondition(PercentFieldComponent);
