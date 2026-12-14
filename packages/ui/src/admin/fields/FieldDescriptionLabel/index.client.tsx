'use client';

import './index.css';

import { getTranslation } from '@payloadcms/translations';
import { FieldLabel, useEditDepth, useForm, useTranslation } from '@payloadcms/ui';
import type { StaticLabel } from 'payload';
import { type MouseEvent, type ReactNode, useState } from 'react';

import { Tooltip } from '../../../components/tooltip.js';
import InfoCircleIcon from '../../../icons/icons/InfoCircleIcon.js';
import { useFieldLabelFor } from './labelFor.client.js';

/** A field's label with an info button after it that shows `description` on hover, focus or tap. */
export type FieldDescriptionLabelClientProps = {
  description?: string;
  label?: false | StaticLabel;
  localized?: boolean;
  path?: string;
  required?: boolean;
  type: string;
};

const generatedIDPrefix: Record<string, string> = {
  checkbox: 'field',
  date: 'date-input',
  select: 'input',
  text: 'field',
  textarea: 'field',
};

const requiredAccessibleState = new Set(['code', 'email', 'json', 'richText', 'select', 'text']);

const spanLabel = new Set(['code', 'json', 'upload']);

function inputID(type: string, path: string, editDepth: number, uuid?: string) {
  const flat = path.replace(/\./g, '__');
  const prefix = generatedIDPrefix[type];

  if (!prefix) return `field-${flat}`;

  return `${prefix}-${flat}${editDepth > 1 ? `-${editDepth}` : ''}${uuid ? `-${uuid}` : ''}`;
}

function DescriptionButton({ description, label }: { description: string; label: string }) {
  const [open, setOpen] = useState(false);

  const openOnPress = (event: MouseEvent) => {
    event.preventDefault();
    setOpen(true);
  };

  return (
    <Tooltip delay={200} label={description} onOpenChange={setOpen} open={open}>
      <button
        aria-label={label ? `About ${label}` : 'About this field'}
        className="fb-field-description-label__button fb-slide-none"
        onClick={openOnPress}
        type="button"
      >
        <InfoCircleIcon aria-hidden size={14} />
      </button>
    </Tooltip>
  );
}

export function FieldDescriptionLabelClient({
  description,
  label,
  localized,
  path,
  required,
  type,
}: FieldDescriptionLabelClientProps): ReactNode {
  const { i18n } = useTranslation();
  const { uuid } = useForm();
  const editDepth = useEditDepth();
  const labelFor = useFieldLabelFor();

  if (!path) return <FieldLabel hideLocale label={label || undefined} unstyled />;

  const fieldLabel = (
    <FieldLabel
      as={spanLabel.has(type) ? 'span' : 'label'}
      hasRequiredAccessibleState={requiredAccessibleState.has(type)}
      htmlFor={labelFor ?? inputID(type, path, editDepth, uuid)}
      label={label || undefined}
      localized={localized}
      path={path}
      required={required}
    />
  );

  if (!description) return fieldLabel;

  return (
    <span className="fb-field-description-label field-label">
      {fieldLabel}
      <DescriptionButton
        description={description}
        label={label ? getTranslation(label, i18n) : ''}
      />
    </span>
  );
}
