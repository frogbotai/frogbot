'use client';

import type { I18nClient } from '@payloadcms/translations';
import {
  RenderFields,
  useConfig,
  useDocumentInfo,
  useFormFields,
  useOperation,
  usePreferences,
  useTranslation,
  withCondition,
} from '@payloadcms/ui';
import type {
  ClientField,
  RadioFieldClient,
  RelationshipFieldClient,
  SanitizedFieldPermissions,
  SanitizedFieldsPermissions,
  SelectFieldClient,
} from 'payload';
import { getFieldPermissions } from 'payload/shared';
import { type ComponentType, useEffect, useRef, useState } from 'react';

import { hasOptionColors } from '../../fields/optionColor.js';
import { ReadOnlyField } from '../../fields/ReadOnly/index.client.js';
import { useRecordDateField } from '../../fields/RecordDate/useRecordDateField.client.js';
import { type Translate } from '../notify.js';
import { AUTO_ROWS_SHOWN, getPanelRowsPreferenceKey } from './config.js';
import { emptyText } from './emptyText.js';
import { type PanelRow, usePanelLayout } from './PanelConfig.client.js';
import { isPanelMenuField, PanelMenuProperty } from './PanelMenuProperty.client.js';
import { isPersonField, PanelPersonField } from './PanelPersonField.client.js';
import { PanelRangeGuard } from './PanelRangeGuard.client.js';
import { PanelSelectField } from './PanelSelectField.client.js';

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

type RowProps = { field: ClientField; path: string; readOnly: boolean };

const SelectRow = withCondition(({ field, path, readOnly }: RowProps) => (
  <PanelSelectField
    field={field as RadioFieldClient | SelectFieldClient}
    path={path}
    readOnly={readOnly}
  />
));

const PersonRow = withCondition(({ field, path, readOnly }: RowProps) => (
  <PanelPersonField field={field as RelationshipFieldClient} path={path} readOnly={readOnly} />
));

function isDefaultReadOnlyField(field: ClientField): boolean {
  return field.admin?.custom?.frogbot?.readOnlyField === true;
}

const PlainRow = ({ field, path, readOnly }: RowProps) => (
  <ReadOnlyField field={field} path={path} readOnly={readOnly} />
);

function rowComponent(
  field: ClientField,
  isAuth: (slug: string) => boolean,
): ComponentType<RowProps> | undefined {
  if (field.type === 'select' && hasOptionColors(field)) {
    return SelectRow;
  }

  if (field.type === 'relationship' && isPersonField(field, isAuth)) return PersonRow;

  if (isDefaultReadOnlyField(field)) return PlainRow;

  return undefined;
}

const EMPTY_TEXT_TYPES = new Set(['email', 'number', 'relationship', 'select', 'text']);

function withEmptyText(field: ClientField, i18n: I18nClient): ClientField {
  const admin = (field as { admin?: { placeholder?: unknown } }).admin;

  if (!EMPTY_TEXT_TYPES.has(field.type) || admin?.placeholder) return field;

  return { ...field, admin: { ...admin, placeholder: emptyText(field, i18n) } } as ClientField;
}

type PanelPropertyProps = PanelRow & {
  permissions: SanitizedFieldsPermissions;
  readOnly: boolean;
  slug: string;
};

function PanelProperty({
  field,
  parentPath,
  path,
  permissions,
  readOnly,
  slug,
}: PanelPropertyProps) {
  const shown = useRecordDateField(field, path);
  const { i18n } = useTranslation();
  const operation = useOperation();
  const { getEntityConfig } = useConfig();
  const ownField = useFormFields(([fields]) => fields?.[path]?.customComponents?.Field);
  const custom = isDefaultReadOnlyField(field) ? undefined : ownField;
  const menu = custom === undefined && isPanelMenuField(field);
  const isAuth = (collectionSlug: string) => Boolean(getEntityConfig({ collectionSlug })?.auth);
  const Row = custom === undefined && !menu ? rowComponent(shown, isAuth) : undefined;

  if (menu) {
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

  if (!Row) {
    return (
      <RenderFields
        className="fb-record-panel-properties__row"
        fields={[withEmptyText(shown, i18n)]}
        forceRender
        parentIndexPath=""
        parentPath={parentPath}
        parentSchemaPath={[slug, parentPath].filter(Boolean).join('.')}
        permissions={permissions}
        readOnly={readOnly}
      />
    );
  }

  const access = getFieldPermissions({
    field: shown,
    operation: operation ?? 'update',
    parentName: parentPath.split('.').at(-1) ?? '',
    permissions,
  });

  if (!access.read) return null;

  return (
    <div className="fb-record-panel-properties__row">
      <Row
        field={Row === PlainRow ? withEmptyText(shown, i18n) : shown}
        path={path}
        readOnly={
          !access.operation ||
          (shown.admin?.readOnly === false ? false : readOnly || Boolean(shown.admin?.readOnly))
        }
      />
    </div>
  );
}

/**
 * The panel's property rows, one grid with one label column: the pinned `properties` first, then
 * every other short field in config order. Past eight of those, the rest wait behind "Show N more
 * fields", which each user's preferences remember per collection, and which opens by itself, without
 * saving, when one of them has an error, and stays open after it's fixed. Labels cut off with an
 * ellipsis show in full as their tooltip.
 */
export function RecordPanelProperties() {
  const layout = usePanelLayout();
  const { i18n } = useTranslation();
  const t = i18n.t as Translate;
  const { docPermissions, hasSavePermission, isTrashed } = useDocumentInfo();
  const { getPreference, setPreference } = usePreferences();
  const slug = layout?.collectionConfig.slug ?? '';
  const key = getPanelRowsPreferenceKey(slug);
  const [open, setOpen] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const autoRows = layout?.autoRows ?? [];
  const more = autoRows.slice(AUTO_ROWS_SHOWN);
  const failing = useFormFields(([fields]) =>
    more.some(({ path }) => fields?.[path]?.valid === false),
  );

  useEffect(() => {
    if (!slug) return;
    let current = true;

    void getPreference<{ open?: boolean } | undefined>(key).then((value) => {
      if (current && value?.open) setOpen(true);
    });

    return () => {
      current = false;
    };
  }, [getPreference, key, slug]);

  useEffect(() => {
    if (failing) setOpen(true);
  }, [failing]);

  useEffect(() => {
    for (const label of list.current?.querySelectorAll<HTMLElement>(
      ':is(.field-type, .fb-field-description-label) > :is(.field-label, label):not(.fb-field-description-label), .checkbox-input__wrap > .field-label:not(.fb-field-description-label)',
    ) ?? []) {
      label.title = [...label.childNodes]
        .filter((node) => !(node instanceof Element && node.classList.contains('required')))
        .map((node) => node.textContent)
        .join('')
        .trim();
    }
  });

  if (!layout) return null;
  const rows = [...layout.properties, ...autoRows.slice(0, AUTO_ROWS_SHOWN)];
  if (open || failing) rows.push(...more);
  if (!rows.length) return null;
  const range = Object.entries(layout.ranges).find(([, value]) => value.role === 'start');

  const readOnly = !hasSavePermission || Boolean(isTrashed);

  const toggle = () => {
    const next = !open;
    setOpen(next);
    void setPreference(key, { open: next });
  };

  return (
    <div className="fb-record-panel-properties" ref={list}>
      {range ? <PanelRangeGuard end={range[1].other} start={range[0]} /> : null}
      {rows.map((row) => (
        <PanelProperty
          {...row}
          key={row.path}
          permissions={permissionsAt(docPermissions?.fields, row.parentPath) ?? {}}
          readOnly={readOnly}
          slug={slug}
        />
      ))}
      {more.length && !failing ? (
        <button
          aria-expanded={open}
          className="fb-record-panel-properties__more fb-slide-right-1"
          onClick={toggle}
          type="button"
        >
          {open
            ? t('frogbot:panelFewerFields')
            : more.length === 1
              ? t('frogbot:panelMoreField')
              : t('frogbot:panelMoreFields', { count: more.length })}
        </button>
      ) : null}
    </div>
  );
}
