'use client';

import { getTranslation } from '@payloadcms/translations';
import { ListSearchFilter, PopupList, useListQuery, useTranslation } from '@payloadcms/ui';
import type { ClientField } from 'payload';
import { isFieldDisabled } from 'payload/shared';
import { type ReactNode, useEffect, useRef, useState } from 'react';

import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '../../../components/sheet.js';
import FilterIcon from '../../../icons/icons/FilterIcon.js';
import SearchIcon from '../../../icons/icons/SearchIcon.js';
import SettingIcon from '../../../icons/icons/SettingIcon.js';
import { type Translate } from '../notify.js';
import { DisplaySections } from './DisplayControl.client.js';
import { SortBuilder } from './SortBuilder.client.js';

const baseClass = 'fb-phone-tools';

const groupableTypes = new Set([
  'checkbox',
  'date',
  'email',
  'number',
  'radio',
  'relationship',
  'select',
  'text',
  'textarea',
  'upload',
]);

function topFields(fields: ClientField[]): ClientField[] {
  return fields.flatMap((field) => {
    if ('name' in field && field.name) return [field];
    if (field.type === 'tabs') {
      return field.tabs.flatMap((tab) => ('name' in tab && tab.name ? [] : topFields(tab.fields)));
    }

    return 'fields' in field && Array.isArray(field.fields) ? topFields(field.fields) : [];
  });
}

function groupFields(fields: ClientField[]) {
  return topFields(fields).filter(
    (field): field is ClientField & { name: string } =>
      'name' in field &&
      field.name !== 'id' &&
      groupableTypes.has(field.type) &&
      !field.admin?.hidden &&
      !field.admin?.disabled &&
      !isFieldDisabled(field, 'groupBy'),
  );
}

function PhoneSearch() {
  const { handleSearchChange, query, setSearchInput } = useListQuery();
  const { i18n } = useTranslation();
  const t = i18n.t as Translate;
  const search = typeof query?.search === 'string' ? query.search : '';
  const [open, setOpen] = useState(Boolean(search));
  const ref = useRef<HTMLDivElement>(null);
  const tapped = useRef(false);
  const label = t('frogbot:openSearch');

  useEffect(() => {
    if (!open || !tapped.current) return;
    tapped.current = false;
    ref.current?.querySelector('input')?.focus();
  }, [open]);

  if (!open && !search) {
    return (
      <button
        aria-label={label}
        className={`${baseClass}__icon fb-slide-none`}
        onClick={() => {
          tapped.current = true;
          setOpen(true);
        }}
        title={label}
        type="button"
      >
        <SearchIcon aria-hidden size={18} />
      </button>
    );
  }

  const collapse = () => {
    if (!ref.current?.querySelector('input')?.value) setOpen(false);
  };

  return (
    <div
      className={`${baseClass}__search`}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) collapse();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') collapse();
      }}
      ref={ref}
    >
      <ListSearchFilter
        label={label}
        onSearchChange={(value) => void handleSearchChange?.(value)}
        onSearchInputChange={setSearchInput}
        searchQueryParam={search}
      />
    </div>
  );
}

function GroupOptions({ fields }: { fields: ClientField[] }) {
  const { query, refineListData } = useListQuery();
  const { i18n } = useTranslation();
  const t = i18n.t as Translate;
  const current = query?.groupBy?.replace(/^-/, '') ?? '';

  return (
    <PopupList.RadioGroup>
      <PopupList.RadioGroupItem
        active={!current}
        onClick={() => void refineListData({ groupBy: '', page: 1 })}
      >
        {t('general:none')}
      </PopupList.RadioGroupItem>
      {groupFields(fields).map((field) => (
        <PopupList.RadioGroupItem
          active={current === field.name}
          key={field.name}
          onClick={() => void refineListData({ groupBy: field.name, page: 1 })}
        >
          {'label' in field && field.label
            ? getTranslation(field.label as Parameters<typeof getTranslation>[0], i18n)
            : field.name}
        </PopupList.RadioGroupItem>
      ))}
    </PopupList.RadioGroup>
  );
}

/**
 * The phone toolbar, one short row: a search icon that opens a full-width search, Filter with its
 * count, View options and the create button. View options opens a bottom sheet with Group, Sort,
 * Display, the view's own toolbar and the collection's menu items, so every control is two taps
 * away.
 */
export function MobileViewControls({
  children,
  collectionSlug,
  display,
  enableColumns,
  enableGroupBy,
  enableSort,
  fields,
  filterCount,
  listMenuItems,
  manualSortField,
  onWhereToggle,
  toolbar,
  whereOpen,
}: {
  /** The create button. */
  children?: ReactNode;
  collectionSlug: string;
  display?: ReactNode;
  enableColumns: boolean;
  enableGroupBy: boolean;
  enableSort: boolean;
  fields: ClientField[];
  filterCount: number;
  listMenuItems?: ReactNode[];
  manualSortField?: string;
  onWhereToggle: () => void;
  toolbar?: ReactNode[];
  whereOpen: boolean;
}) {
  const { i18n } = useTranslation();
  const t = i18n.t as Translate;
  const groupable = enableGroupBy && groupFields(fields).length > 0;

  return (
    <div className={baseClass}>
      <PhoneSearch />
      <button
        aria-controls="list-controls-where"
        aria-expanded={whereOpen}
        className={`${baseClass}__button fb-slide-none`}
        data-active={filterCount ? '' : undefined}
        id="toggle-list-filters"
        onClick={onWhereToggle}
        type="button"
      >
        <FilterIcon aria-hidden size={16} />
        <span>{filterCount ? `${t('general:filter')} · ${filterCount}` : t('general:filter')}</span>
      </button>
      <Sheet>
        <SheetTrigger asChild>
          <button className={`${baseClass}__button fb-slide-none`} id="view-options" type="button">
            <SettingIcon aria-hidden size={16} />
            <span>{t('frogbot:viewOptions')}</span>
          </button>
        </SheetTrigger>
        <SheetContent aria-describedby={undefined} className={`${baseClass}__sheet`} side="bottom">
          <SheetTitle>{t('frogbot:viewOptions')}</SheetTitle>
          {toolbar?.length ? (
            <section className={`${baseClass}__section ${baseClass}__toolbar`}>
              <PopupList.GroupLabel label={t('frogbot:view')} />
              {toolbar}
            </section>
          ) : null}
          {groupable ? (
            <section className={`${baseClass}__section`}>
              <PopupList.GroupLabel label={t('frogbot:group')} />
              <GroupOptions fields={fields} />
            </section>
          ) : null}
          {enableSort ? (
            <section className={`${baseClass}__section`}>
              <SortBuilder
                collectionSlug={collectionSlug}
                fields={fields}
                manualField={manualSortField}
              />
            </section>
          ) : null}
          {display || enableColumns ? (
            <section className={`${baseClass}__section`}>
              <DisplaySections columns={enableColumns} options={display} />
            </section>
          ) : null}
          {listMenuItems?.length ? (
            <section className={`${baseClass}__section`}>
              <PopupList.ButtonGroup className="popup-button-list--with-icons">
                {listMenuItems}
              </PopupList.ButtonGroup>
            </section>
          ) : null}
        </SheetContent>
      </Sheet>
      <span className={`${baseClass}__spacer`} />
      <div className={`${baseClass}__create`}>{children}</div>
    </div>
  );
}
