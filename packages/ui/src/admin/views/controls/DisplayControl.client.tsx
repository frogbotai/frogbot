'use client';

import { getTranslation } from '@payloadcms/translations';
import {
  Button,
  DraggableSortable,
  Popup,
  PopupList,
  useDraggableSortable,
  useTableColumns,
  useTranslation,
} from '@payloadcms/ui';
import { fieldIsHiddenOrDisabled, isFieldDisabled } from 'payload/shared';
import type { ReactNode } from 'react';

import ListIcon from '../../../icons/icons/ListIcon.js';
import { settingIcon } from '../../../icons/icons/SettingIcon.js';
import { type Translate } from '../notify.js';
import { iconMask } from './toolbarState.js';

const displayIcon = iconMask(settingIcon);

function ColumnItem({
  accessor,
  active,
  label,
  onToggle,
}: {
  accessor: string;
  active: boolean;
  label: string;
  onToggle: () => void;
}) {
  const { t } = useTranslation();
  const { attributes, isDragging, listeners, setActivatorNodeRef, setNodeRef, transform } =
    useDraggableSortable({ id: accessor });

  return (
    <div
      className={`fb-display__column${isDragging ? ' fb-display__column--dragging' : ''}`}
      ref={setNodeRef}
      style={{ ...attributes.style, transform: isDragging ? undefined : transform }}
    >
      <span
        {...attributes}
        {...listeners}
        aria-label={`${t('general:dragToReorder')}: ${label}`}
        className="fb-display__drag"
        ref={setActivatorNodeRef}
      >
        <ListIcon aria-hidden size={14} />
      </span>
      <PopupList.CheckboxGroupItem active={active} onClick={onToggle}>
        {label}
      </PopupList.CheckboxGroupItem>
    </div>
  );
}

/**
 * The columns the view can show, in their order: each a check item that turns it on or off, with
 * a handle to drag it to another place, as Payload's column picker does.
 */
export function DisplayColumns() {
  const { columns, moveColumn, toggleColumn } = useTableColumns();
  const { i18n } = useTranslation();

  const items = columns.filter(
    ({ accessor, field }) =>
      accessor !== 'id' &&
      Boolean(field) &&
      !fieldIsHiddenOrDisabled(field) &&
      !isFieldDisabled(field, 'column'),
  );

  const indexOf = (accessor: string) => columns.findIndex((column) => column.accessor === accessor);

  return (
    <PopupList.CheckboxGroup className="fb-display__columns">
      <DraggableSortable
        ids={items.map(({ accessor }) => accessor)}
        onDragEnd={({ moveFromIndex, moveToIndex }) => {
          const from = items[moveFromIndex];
          const to = items[moveToIndex];
          if (!from || !to || from === to) return;

          void moveColumn({ fromIndex: indexOf(from.accessor), toIndex: indexOf(to.accessor) });
        }}
      >
        {items.map(({ accessor, active, field }) => (
          <ColumnItem
            accessor={accessor}
            active={active}
            key={accessor}
            label={
              'label' in field && field.label
                ? String(getTranslation(field.label as Parameters<typeof getTranslation>[0], i18n))
                : accessor
            }
            onToggle={() => void toggleColumn(accessor)}
          />
        ))}
      </DraggableSortable>
    </PopupList.CheckboxGroup>
  );
}

/** The sections a view's `Display` menu holds: the view's own (row height) and its columns. */
export function DisplaySections({ columns, options }: { columns: boolean; options?: ReactNode }) {
  const { i18n } = useTranslation();
  const t = i18n.t as Translate;

  return (
    <>
      {options ? (
        <>
          <PopupList.GroupLabel label={t('frogbot:rowHeight')} />
          {options}
        </>
      ) : null}
      {options && columns ? <PopupList.Divider /> : null}
      {columns ? (
        <>
          <PopupList.GroupLabel label={t('general:columns')} />
          <DisplayColumns />
        </>
      ) : null}
    </>
  );
}

/**
 * The toolbar's `Display` menu: how the view's rows look, the list's row height and the columns a
 * view shows, in one place instead of a button each.
 */
export function DisplayControl({ columns, options }: { columns: boolean; options?: ReactNode }) {
  const { i18n } = useTranslation();
  const label = (i18n.t as Translate)('frogbot:display');

  if (!columns && !options) return null;

  return (
    <Popup
      className="fb-display"
      horizontalAlign="right"
      id="display"
      popupType="menu"
      render={() => <DisplaySections columns={columns} options={options} />}
      renderButton={({ active, onClick, onKeyDown, ...ariaProps }) => (
        <Button
          buttonStyle="secondary"
          className="fb-tool"
          extraButtonProps={{
            onKeyDown,
            style: { '--fb-tool-icon': displayIcon } as React.CSSProperties,
            title: label,
          }}
          id="toggle-display"
          onClick={onClick}
          selected={active}
          size="medium"
          {...ariaProps}
        >
          {label}
        </Button>
      )}
      verticalAlign="bottom"
    />
  );
}
