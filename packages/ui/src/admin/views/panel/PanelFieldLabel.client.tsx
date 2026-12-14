'use client';

import { RenderCustomComponent, useFormFields } from '@payloadcms/ui';
import type { ReactNode } from 'react';

import { FieldLabelFor } from '../../fields/FieldDescriptionLabel/labelFor.client.js';

/**
 * A panel row's label: the field's `Label` component from form state when it has one, as Payload's
 * fields draw it, pointed at the row's own input, and the row's `fallback` otherwise. A field with
 * `admin.descriptionAppearance: 'tooltip'` gets its info button here, as on the edit page.
 */
export function PanelFieldLabel({
  fallback,
  htmlFor,
  path,
}: {
  fallback: ReactNode;
  htmlFor: string;
  path: string;
}): ReactNode {
  const Label = useFormFields(([fields]) => fields?.[path]?.customComponents?.Label);

  return (
    <FieldLabelFor value={htmlFor}>
      <RenderCustomComponent CustomComponent={Label} Fallback={fallback} />
    </FieldLabelFor>
  );
}
