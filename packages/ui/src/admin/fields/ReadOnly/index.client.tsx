'use client';

import {
  CheckboxField,
  DateTimeField,
  EmailField,
  NumberField,
  RadioGroupField,
  RelationshipField,
  SelectField,
  TextareaField,
  TextField,
  useField,
  useFormFields,
  useTranslation,
  withCondition,
} from '@payloadcms/ui';
import type { ClientField, ClientFieldBase } from 'payload';
import type { ComponentType, ReactNode } from 'react';

import { Value } from '../../../components/value.js';
import { formatRecordDate, type RecordDateField } from '../formatRecordDate.js';
import { isKindReadOnly } from '../kind.js';
import { KindFieldLayout, type KindFieldLayoutProps } from '../KindFieldLayout/index.client.js';
import { useRecordDateContext } from '../ViewerTime/index.client.js';
import { OptionsText } from './OptionsText.client.js';
import { isEmptyReadOnlyValue, toValueList } from './readOnlyText.js';
import { ReadOnlyValue } from './ReadOnlyValue.client.js';
import { RelatedTitles } from './RelatedTitles.client.js';

type ReadOnlyFieldProps = ClientFieldBase<ClientField> & { readonly path: string };

const INPUTS: Record<string, ComponentType<never>> = {
  checkbox: CheckboxField,
  date: DateTimeField,
  email: EmailField,
  number: NumberField,
  radio: RadioGroupField,
  relationship: RelationshipField,
  select: SelectField,
  text: TextField,
  textarea: TextareaField,
};

function joined(items: ReactNode[]): ReactNode {
  return items.flatMap((item, index) => (index === 0 ? [item] : [', ', item]));
}

function DateText({ field, path, value }: { field: ClientField; path: string; value: unknown }) {
  const context = useRecordDateContext();
  const zone = useFormFields(([fields]) => fields?.[`${path}_tz`]?.value);

  if (isEmptyReadOnlyValue(value)) return null;

  const row = 'name' in field ? { [`${field.name}_tz`]: zone } : undefined;
  const date = formatRecordDate(value, { ...context, field: field as RecordDateField, row });

  return date ? <time dateTime={date.dateTime}>{date.text}</time> : String(value);
}

function NumberText({ value }: { value: unknown }) {
  const { i18n } = useTranslation();

  return joined(
    toValueList(value).map((item, index) =>
      typeof item === 'number' ? (
        <Value key={index} locale={i18n.language} value={item} />
      ) : (
        String(item)
      ),
    ),
  );
}

function ValueText({ field, path, value }: { field: ClientField; path: string; value: unknown }) {
  switch (field.type) {
    case 'checkbox':
      return value === true ? 'Yes' : 'No';
    case 'date':
      return <DateText field={field} path={path} value={value} />;
    case 'number':
      return <NumberText value={value} />;
    case 'radio':
    case 'select':
      return <OptionsText field={field} value={value} />;
    case 'relationship':
      return <RelatedTitles field={field} value={value} />;
    default:
      return toValueList(value).map(String).join(', ');
  }
}

function ReadOnlyFieldText({ field, path: pathFromProps }: ReadOnlyFieldProps) {
  const { customComponents, path, showError, value } = useField<unknown>({
    potentiallyStalePath: pathFromProps,
  });

  return (
    <KindFieldLayout
      base={field.type === 'number' ? 'number' : field.type === 'select' ? 'select' : 'text'}
      className="fb-read-only"
      customComponents={customComponents}
      field={field as KindFieldLayoutProps['field']}
      labelAs="span"
      path={path}
      readOnly
      showError={showError}
    >
      <ReadOnlyValue>
        {field.type !== 'checkbox' && isEmptyReadOnlyValue(value) ? null : (
          <ValueText field={field} path={path} value={value} />
        )}
      </ReadOnlyValue>
    </KindFieldLayout>
  );
}

const ReadOnlyText = withCondition(ReadOnlyFieldText);

function isLockedByParent(field: ClientField): boolean {
  const custom = field.admin?.custom as { frogbot?: { lockedByParent?: unknown } } | undefined;

  return custom?.frogbot?.lockedByParent === true;
}

/**
 * The default `Field` core puts on text, textarea, number, date, select, radio, checkbox, email and
 * relationship fields. Editable, it is Payload's own field for the type. Read-only, from the config,
 * a read-only parent or the viewer's access, it is the field's label over its value as plain text:
 * option labels or coloured pills, dates as every FrogBot view writes them, related records as
 * linked titles, Yes or No, a dash when empty. Set another `Field` to get the input back. Payload
 * hands a custom `Field` no read-only flag from its parent, so core marks a field under a
 * read-only container `custom.frogbot.lockedByParent`, and only this component reads it.
 */
export function ReadOnlyField(props: ReadOnlyFieldProps) {
  const Input = INPUTS[props.field.type];

  if (Input && !isKindReadOnly(props) && !isLockedByParent(props.field)) {
    const Editable = Input as ComponentType<ReadOnlyFieldProps>;

    return <Editable {...props} />;
  }

  return <ReadOnlyText {...props} />;
}
