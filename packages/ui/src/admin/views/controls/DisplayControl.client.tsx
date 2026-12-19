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

import GripVerticalIcon from '../../../icons/icons/GripVerticalIcon.js';
import { settingIcon } from '../../../icons/icons/SettingIcon.js';
import { type Translate } from '../notify.js';
import { iconMask } from './toolbarState.js';

const displayIcon = iconMask(settingIcon);

/** One column in the `Display` menu's list. */
export type DisplayColumnItem = {
  accessor: string;
  active: boolean;
  label: string;
};

export type DisplayColumnListProps = {
  /** The handle's accessible name before the column's label, `Drag to reorder`. */
  dragLabel: string;
  items: DisplayColumnItem[];
  /** Moves the column at `fromIndex` of `items` to `toIndex`. */
  onMove: (move: { fromIndex: number; toIndex: number }) => void;
  onToggle: (accessor: string) => void;
};

function ColumnRow({
  dragLabel,
  item,
  onToggle,
}: {
  dragLabel: string;
  item: DisplayColumnItem;
  onToggle: (accessor: string) => void;
}) {
  const { attributes, isDragging, listeners, setActivatorNodeRef, setNodeRef, transform } =
    useDraggableSortable({ id: item.accessor });

  return (
    <div
      className={`fb-display__column${isDragging ? ' fb-display__column--placeholder' : ''}`}
      ref={setNodeRef}
      style={{ ...attributes.style, transform }}
    >
      <span
        {...attributes}
        {...listeners}
        aria-label={`${dragLabel}: ${item.label}`}
        className="fb-display__drag"
        ref={setActivatorNodeRef}
      >
        <GripVerticalIcon aria-hidden size={16} />
      </span>
      <PopupList.CheckboxGroupItem active={item.active} onClick={() => onToggle(item.accessor)}>
        {item.label}
      </PopupList.CheckboxGroupItem>
    </div>
  );
}

function ColumnOverlay({ item }: { item: DisplayColumnItem }) {
  return (
    <div aria-hidden className="fb-display__column fb-display__column--overlay" inert>
      <span className="fb-display__drag">
        <GripVerticalIcon aria-hidden size={16} />
      </span>
      <PopupList.CheckboxGroupItem active={item.active}>{item.label}</PopupList.CheckboxGroupItem>
    </div>
  );
}

/**
 * The `Display` menu's columns, in their order: each a check item that turns it on or off, with a
 * grip that drags it to another place, by pointer or by keyboard (Space, arrows, Space).
 * While a row drags, a raised copy follows the pointer and the row's own slot stays as an empty
 * placeholder that moves to where the row will land, as Firmware's `Sortable` does. It takes plain
 * items and callbacks, so it renders without Payload's table-columns provider.
 */
export function DisplayColumnList({ dragLabel, items, onMove, onToggle }: DisplayColumnListProps) {
  return (
    <PopupList.CheckboxGroup className="fb-display__columns">
      <DraggableSortable
        ids={items.map(({ accessor }) => accessor)}
        onDragEnd={({ moveFromIndex, moveToIndex }) => {
          if (moveFromIndex === moveToIndex) return;

          onMove({ fromIndex: moveFromIndex, toIndex: moveToIndex });
        }}
        renderDragOverlay={(id) => {
          const item = items.find(({ accessor }) => accessor === id);

          return item ? <ColumnOverlay item={item} /> : null;
        }}
      >
        {items.map((item) => (
          <ColumnRow dragLabel={dragLabel} item={item} key={item.accessor} onToggle={onToggle} />
        ))}
      </DraggableSortable>
    </PopupList.CheckboxGroup>
  );
}

/** The view's columns from Payload's table-columns provider, in the `Display` menu. */
export function DisplayColumns() {
  const { columns, moveColumn, toggleColumn } = useTableColumns();
  const { i18n, t } = useTranslation();

  const shown = columns.filter(
    ({ accessor, field }) =>
      accessor !== 'id' &&
      Boolean(field) &&
      !fieldIsHiddenOrDisabled(field) &&
      !isFieldDisabled(field, 'column'),
  );

  const items = shown.map(({ accessor, active, field }) => ({
    accessor,
    active,
    label:
      'label' in field && field.label
        ? String(getTranslation(field.label as Parameters<typeof getTranslation>[0], i18n))
        : accessor,
  }));

  const indexOf = (accessor?: string) =>
    columns.findIndex((column) => column.accessor === accessor);

  return (
    <DisplayColumnList
      dragLabel={t('general:dragToReorder')}
      items={items}
      onMove={({ fromIndex, toIndex }) => {
        const from = indexOf(items[fromIndex]?.accessor);
        const to = indexOf(items[toIndex]?.accessor);
        if (from < 0 || to < 0) return;

        void moveColumn({ fromIndex: from, toIndex: to });
      }}
      onToggle={(accessor) => void toggleColumn(accessor)}
    />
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
