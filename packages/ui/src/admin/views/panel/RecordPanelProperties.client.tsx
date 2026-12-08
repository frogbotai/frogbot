'use client';

import {
  RenderFields,
  useConfig,
  useDocumentInfo,
  useFormFields,
  useTranslation,
} from '@payloadcms/ui';
import type {
  ClientField,
  DateFieldClient,
  SanitizedFieldPermissions,
  SanitizedFieldsPermissions,
} from 'payload';

import { weekStartFor } from '../../../calendar/core/locale.js';
import {
  readDateSettings,
  type RecordDateField,
  recordDatePattern,
} from '../../fields/formatRecordDate.js';
import { usePanelLayout } from './PanelConfig.client.js';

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

function useDateField(field: ClientField, path: string): ClientField {
  const value = useFormFields(([fields]) => (field.type === 'date' ? fields[path]?.value : null));
  const { config } = useConfig();
  const { i18n } = useTranslation();

  if (field.type !== 'date') return field;

  const { dateFormat, weekStartsOn } = readDateSettings(config.admin);
  const date = (field.admin?.date ?? {}) as { overrides?: object };

  return {
    ...field,
    admin: {
      ...field.admin,
      date: {
        ...date,
        displayFormat: recordDatePattern(field as RecordDateField, {
          dateFormat,
          locale: i18n.language,
          now: new Date(),
          value,
        }),
        overrides: {
          calendarStartDay: weekStartFor(i18n.language, {
            configured: weekStartsOn,
            dateFNS: i18n.dateFNS,
          }),
          ...date.overrides,
        },
      },
    },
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
  const shown = useDateField(field, path);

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
