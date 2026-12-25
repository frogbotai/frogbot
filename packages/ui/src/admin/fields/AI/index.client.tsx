'use client';

import './index.css';

import { getTranslation } from '@payloadcms/translations';
import {
  isFieldRTL,
  ReactSelect,
  type ReactSelectOption,
  useConfig,
  useDocumentInfo,
  useField,
  useLocale,
  useTranslation,
  withCondition,
} from '@payloadcms/ui';
import { aiFieldPaths, type AIFieldStatus, isAIFieldInputSet } from 'frogbot/fields';
import type {
  ClientField,
  LabelFunction,
  OptionObject,
  SelectFieldClientProps,
  TextFieldClientProps,
  Validate,
} from 'payload';
import { type ChangeEvent, useCallback, useEffect, useMemo, useRef } from 'react';

import { Button } from '../../../components/button.js';
import { GlowSpinner } from '../../../components/glow-spinner.js';
import { Input } from '../../../components/input.js';
import { isKindReadOnly } from '../kind.js';
import { KindFieldLayout } from '../KindFieldLayout/index.client.js';
import { OptionsText } from '../ReadOnly/OptionsText.client.js';
import { ReadOnlyValue } from '../ReadOnly/ReadOnlyValue.client.js';
import type { AIFieldDoc } from './poller.js';
import {
  getAIError,
  getAIStatus,
  useAIFieldTarget,
  useLatestRecord,
  usePendingWatch,
  useRegenerate,
} from './useAIRecord.js';

type AIStatusLine = { action?: string; text?: string };

function sameValue(left: unknown, right: unknown): boolean {
  if (!isAIFieldInputSet(left) && !isAIFieldInputSet(right)) return true;

  if (Array.isArray(left) && Array.isArray(right)) {
    return left.length === right.length && left.every((item, index) => item === right[index]);
  }

  return left === right;
}

function getStatusLine(status: AIFieldStatus | null, error: string): AIStatusLine {
  if (status === 'pending') return { text: 'Generating…' };

  if (status === 'done') return { action: 'Regenerate' };

  if (status === 'error') return { action: 'Retry', text: error ? `Failed: ${error}` : 'Failed' };

  if (status === 'manual') {
    return { action: 'Regenerate', text: "Edited by hand, won't update automatically" };
  }

  return { action: 'Generate' };
}

type AIFieldProps = SelectFieldClientProps | TextFieldClientProps;

type AIFieldValue = null | string | string[];

type AIInputProps = {
  disabled: boolean;
  path: string;
  setValue: (value: AIFieldValue) => void;
  value: AIFieldValue | undefined;
};

type AISelectOption = { label: ReturnType<typeof getTranslation>; value: string };

type AISelectAdmin = {
  isClearable?: boolean;
  isSortable?: boolean;
  placeholder?: LabelFunction | string;
};

function isSelectField(field: AIFieldProps['field']): field is SelectFieldClientProps['field'] {
  return field.type === 'select';
}

function toOptionObjects(options: SelectFieldClientProps['field']['options']): OptionObject[] {
  return options.map((option) =>
    typeof option === 'string' ? { label: option, value: option } : option,
  );
}

function getValidateOptions(field: AIFieldProps['field']): Record<string, unknown> {
  if (isSelectField(field)) {
    return { hasMany: field.hasMany ?? false, options: toOptionObjects(field.options) };
  }

  return { maxLength: field.maxLength, minLength: field.minLength };
}

function AITextInput({
  disabled,
  field,
  path,
  setValue,
  value,
}: AIInputProps & { field: TextFieldClientProps['field'] }) {
  const { i18n } = useTranslation();
  const { config } = useConfig();
  const locale = useLocale();
  const { autoComplete, placeholder, rtl } = field.admin ?? {};

  const renderRTL = isFieldRTL({
    fieldLocalized: field.localized,
    fieldRTL: rtl,
    locale,
    localizationConfig: config.localization || undefined,
  });

  const handleChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => setValue(event.target.value),
    [setValue],
  );

  return (
    <Input
      autoComplete={autoComplete || undefined}
      dir={renderRTL ? 'rtl' : undefined}
      disabled={disabled}
      id={`field-${path.replace(/\./g, '__')}`}
      name={path}
      onChange={handleChange}
      placeholder={placeholder ? getTranslation(placeholder, i18n) : undefined}
      type="text"
      value={typeof value === 'string' ? value : ''}
    />
  );
}

function AISelectInput({
  disabled,
  field,
  path,
  setValue,
  value,
}: AIInputProps & { field: SelectFieldClientProps['field'] }) {
  const { hasMany = false } = field;
  const admin = field.admin as AISelectAdmin | undefined;
  const { i18n } = useTranslation();

  const options = useMemo<AISelectOption[]>(
    () =>
      toOptionObjects(field.options).map((option) => ({
        label: getTranslation(option.label, i18n),
        value: option.value,
      })),
    [field.options, i18n],
  );

  const toOption = (selected: string): AISelectOption =>
    options.find((option) => option.value === selected) ?? { label: selected, value: selected };

  const selected = hasMany
    ? (Array.isArray(value) ? value : []).map(toOption)
    : typeof value === 'string' && value !== ''
      ? toOption(value)
      : null;

  const handleChange = useCallback(
    (next: ReactSelectOption | ReactSelectOption[] | null) => {
      if (hasMany) {
        setValue(Array.isArray(next) ? next.map((option) => String(option.value)) : []);

        return;
      }

      setValue(next && !Array.isArray(next) ? String(next.value) : null);
    },
    [hasMany, setValue],
  );

  return (
    <ReactSelect
      disabled={disabled}
      id={`field-${path.replace(/\./g, '__')}`}
      isClearable={admin?.isClearable ?? true}
      isMulti={hasMany}
      isSortable={admin?.isSortable ?? true}
      onChange={handleChange}
      options={options}
      placeholder={admin?.placeholder}
      value={selected as ReactSelectOption | ReactSelectOption[]}
    />
  );
}

function AIFieldComponent(props: AIFieldProps) {
  const { field, path: pathFromProps, validate } = props;
  const readOnly = isKindReadOnly(props);
  const { name } = field;

  const { collectionSlug = '', data, docPermissions, id } = useDocumentInfo();
  const { hasDrafts } = useAIFieldTarget(collectionSlug);
  const validateOptions = useMemo(() => getValidateOptions(field), [field]);

  const memoizedValidate = useCallback<Validate>(
    (value, options) =>
      (validate as Validate | undefined)?.(value, { ...options, ...validateOptions }) ?? true,
    [validate, validateOptions],
  );

  const { customComponents, disabled, path, setValue, showError, value } = useField<AIFieldValue>({
    potentiallyStalePath: pathFromProps,
    validate: memoizedValidate,
  });

  const paths = aiFieldPaths(name);
  const { merge, record } = useLatestRecord(data);
  const status = getAIStatus(record, paths.status);
  const formValue = useRef(value);

  useEffect(() => {
    formValue.current = value;
  });

  const applyDoc = useCallback(
    (doc: AIFieldDoc) => {
      const savedValue = record?.[name];

      if (
        Object.hasOwn(doc, name) &&
        !sameValue(doc[name], savedValue) &&
        sameValue(formValue.current, savedValue)
      ) {
        setValue(doc[name] ?? null, true);
      }

      merge(doc);
    },
    [merge, name, record, setValue],
  );

  usePendingWatch({ collectionSlug, id, name, onDoc: applyDoc, pending: status === 'pending' });

  const { busy, regenerate } = useRegenerate({
    collectionSlug,
    draft: hasDrafts && record?._status === 'draft',
    id,
    name,
    onDoc: applyDoc,
  });

  const error = getAIError(record, paths.error);
  const line = getStatusLine(status, error);
  const action = docPermissions?.update ? line.action : undefined;
  const showStatus = id !== undefined && (line.text || action);

  const inputProps: AIInputProps = {
    disabled: Boolean(readOnly || disabled),
    path,
    setValue,
    value,
  };

  return (
    <KindFieldLayout
      base={isSelectField(field) ? 'select' : 'text'}
      className="ai-field"
      customComponents={customComponents}
      field={field}
      path={path}
      readOnly={readOnly || disabled}
      showError={showError}
    >
      {readOnly ? (
        <ReadOnlyValue>
          {isSelectField(field) ? (
            <OptionsText field={field as ClientField} value={value} />
          ) : (
            value
          )}
        </ReadOnlyValue>
      ) : isSelectField(field) ? (
        <AISelectInput {...inputProps} field={field} />
      ) : (
        <AITextInput {...inputProps} field={field} />
      )}
      {showStatus && (
        <div className="ai-field__status">
          {status === 'pending' && <GlowSpinner size={14} />}
          {line.text && <span>{line.text}</span>}
          {line.text && action && <span aria-hidden> · </span>}
          {action && (
            <Button
              className="ai-field__action"
              disabled={busy}
              onClick={regenerate}
              size="sm"
              type="button"
              variant="link"
            >
              {action}
            </Button>
          )}
        </div>
      )}
    </KindFieldLayout>
  );
}

export const AIField = withCondition(AIFieldComponent);
