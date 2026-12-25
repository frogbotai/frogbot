import { getTranslation, type I18nClient } from '@payloadcms/translations';
import type { ClientField, Description, Field } from 'payload';
import type { ReactNode } from 'react';

import { FieldDescriptionLabelClient } from './index.client.js';

/** Props Payload passes a field's `Label` slot on the edit page and in a list column header. */
export type FieldDescriptionLabelProps = {
  clientField: ClientField;
  field: Field;
  i18n: I18nClient;
  path?: string;
};

function resolveDescription(description: Description | undefined, i18n: I18nClient) {
  if (typeof description === 'function') return description({ i18n, t: i18n.t });

  return description ? getTranslation(description, i18n) : undefined;
}

/**
 * The label of a field with `admin.descriptionAppearance: 'tooltip'`: Payload's label with an info
 * button after it that shows the description. A list column header gets the plain label.
 */
export function FieldDescriptionLabel({
  clientField,
  field,
  i18n,
  path,
}: FieldDescriptionLabelProps): ReactNode {
  const description =
    path && 'admin' in field
      ? resolveDescription((field.admin as { description?: Description }).description, i18n)
      : undefined;

  return (
    <FieldDescriptionLabelClient
      description={description}
      label={'label' in clientField ? clientField.label : undefined}
      localized={'localized' in clientField ? clientField.localized : undefined}
      path={path}
      required={'required' in clientField ? clientField.required : undefined}
      type={clientField.type}
    />
  );
}

/** Draws nothing in a field's `Description` slot, because its label shows the description. */
export function NoFieldDescription(): ReactNode {
  return null;
}
