'use client';

import {
  FieldDescription,
  FieldError,
  FieldLabel,
  type FieldType,
  RenderCustomComponent,
} from '@payloadcms/ui';
import { mergeFieldStyles } from '@payloadcms/ui/shared';
import type {
  NumberFieldClientProps,
  SelectFieldClientProps,
  TextFieldClientProps,
  UploadFieldClientProps,
} from 'payload';
import type { ReactNode } from 'react';

export type KindFieldLayoutProps = {
  base: 'number' | 'select' | 'text' | 'upload';
  children: ReactNode;
  className: string;
  customComponents: FieldType<unknown>['customComponents'];
  errorMessage?: string;
  field:
    | NumberFieldClientProps['field']
    | SelectFieldClientProps['field']
    | TextFieldClientProps['field']
    | UploadFieldClientProps['field'];
  labelAs?: 'label' | 'span';
  path: string;
  readOnly?: boolean;
  showError: boolean;
};

export function KindFieldLayout({
  base,
  children,
  className,
  customComponents: { AfterInput, BeforeInput, Description, Error, Label } = {},
  errorMessage,
  field,
  labelAs,
  path,
  readOnly,
  showError,
}: KindFieldLayoutProps) {
  const { admin, label, localized, required } = field;

  const wrapperClassName = [
    'field-type',
    base,
    className,
    admin?.className,
    showError && 'error',
    readOnly && 'read-only',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={wrapperClassName} style={mergeFieldStyles(field)}>
      <RenderCustomComponent
        CustomComponent={Label}
        Fallback={
          <FieldLabel
            as={labelAs}
            label={label}
            localized={localized}
            path={path}
            required={required}
          />
        }
      />
      <div className="field-type__wrap">
        <RenderCustomComponent
          CustomComponent={Error}
          Fallback={<FieldError message={errorMessage} path={path} showError={showError} />}
        />
        {BeforeInput}
        {children}
        {AfterInput}
        <RenderCustomComponent
          CustomComponent={Description}
          Fallback={<FieldDescription description={admin?.description} path={path} />}
        />
      </div>
    </div>
  );
}
