'use client';

import { RenderFields, useDocumentInfo, useFormFields, useOperation } from '@payloadcms/ui';
import type {
  ClientField,
  DateFieldClient,
  SanitizedFieldPermissions,
  SanitizedFieldsPermissions,
} from 'payload';
import { getFieldPermissions } from 'payload/shared';

import { isShortDate, shortDateDisplayFormat } from '../../fields/shortDate.js';
import { usePanelLayout } from './PanelConfig.client.js';
import { isPanelMenuField, PanelMenuProperty } from './PanelMenuProperty.client.js';

function permissionsAt(
  fields: SanitizedFieldsPermissions | undefined,
  parentPath: string,
): SanitizedFieldsPermissions | undefined {
  if (!parentPath || fields === true || fields === undefined) return fields;

  return parentPath.split('.').reduce<SanitizedFieldsPermissions | undefined>((current, name) => {
    if (current === true || current === undefined) return current;
    const field = current[name] as SanitizedFieldPermissions | undefined;

    return field === true ? true : (field?.fields ?? (field ? true : undefined));
  }, fields);
}

function useShortDate(field: ClientField, path: string): ClientField {
  const value = useFormFields(([fields]) => (field.type === 'date' ? fields[path]?.value : null));

  if (field.type !== 'date' || !isShortDate(field)) return field;

  const date: object = field.admin?.date ?? {};

  return {
    ...field,
    admin: { ...field.admin, date: { ...date, displayFormat: shortDateDisplayFormat(value) } },
  } as DateFieldClient;
}

function PanelProperty({
  field,
  parentPath,
  path,
  permissions,
  readOnly,
  slug,
}: {
  field: ClientField;
  parentPath: string;
  path: string;
  permissions: SanitizedFieldsPermissions;
  readOnly: boolean;
  slug: string;
}) {
  const shown = useShortDate(field, path);
  const operation = useOperation();
  const customField = useFormFields(([fields]) => fields[path]?.customComponents?.Field);

  if (isPanelMenuField(field) && customField === undefined) {
    const access = getFieldPermissions({
      field,
      operation: operation ?? 'update',
      parentName: parentPath.split('.').at(-1) ?? '',
      permissions,
    });

    if (!access.read) return null;

    const locked = (readOnly || field.admin?.readOnly) && field.admin?.readOnly !== false;

    return (
      <PanelMenuProperty
        field={field}
        path={path}
        readOnly={Boolean(locked) || !access.operation}
      />
    );
  }

  return (
    <RenderFields
      className="fb-record-panel-properties__row"
      fields={[shown]}
      forceRender
      parentIndexPath=""
      parentPath={parentPath}
      parentSchemaPath={[slug, parentPath].filter(Boolean).join('.')}
      permissions={permissions}
      readOnly={readOnly}
    />
  );
}

/** The panel's property list: the `properties` fields as label and value rows, in order. */
export function RecordPanelProperties() {
  const layout = usePanelLayout();
  const { docPermissions, hasSavePermission, isTrashed } = useDocumentInfo();

  if (!layout?.properties.length) return null;
  const slug = layout.collectionConfig.slug;

  return (
    <div className="fb-record-panel-properties">
      {layout.properties.map(({ field, parentPath, path }) => (
        <PanelProperty
          field={field}
          key={path}
          parentPath={parentPath}
          path={path}
          permissions={permissionsAt(docPermissions?.fields, parentPath) ?? {}}
          readOnly={!hasSavePermission || Boolean(isTrashed)}
          slug={slug}
        />
      ))}
    </div>
  );
}
