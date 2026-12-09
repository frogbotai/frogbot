'use client';

import './index.css';

import {
  ChevronIcon,
  Popup,
  PopupList,
  usePreferences,
  useRouter,
  useRouteTransition,
  useWindowInfo,
} from '@payloadcms/ui';
import { Fragment, type MouseEvent, type ReactNode, use, useState } from 'react';

import { getLastViewPreferenceKey } from '../../views/preferences.js';
import { settleSaves } from '../../views/records/saveRecord.js';
import { ViewLoadingContext } from '../../views/states/ViewLoading.js';
import { useOverflowTabs } from './useOverflowTabs.js';

const baseClass = 'fb-view-tabs';

/** One tab in a collection's view row. */
export type ViewTab = {
  active: boolean;
  /** A list tab's column headers, which its skeleton shows while the list loads. */
  columns?: string[];
  href: string;
  icon?: ReactNode;
  label: string;
  /** `end` sets the tab apart at the right of the row, quieter, as Trash and the hierarchy tab are. */
  placement?: 'end';
  /** Set on the collection's own views, so opening the collection again returns to the last one. */
  remember?: boolean;
  slug: string;
};

export type ViewTabsProps = {
  collectionSlug: string;
  /** The active view's own actions, such as Reset to default, in a menu on its tab. */
  menuItems?: ReactNode[];
  tabs: ViewTab[];
};

/**
 * A collection's views as a row of tabs under the title, one per view, then Trash and the
 * hierarchy tab apart at the right. Each tab is a link to its view's route. Tabs that don't fit go
 * into a `More` menu, and the active tab carries a menu of the view's own actions. Below Payload's
 * small breakpoint the row becomes one menu.
 */
export function ViewTabs({ collectionSlug, menuItems, tabs }: ViewTabsProps) {
  const { setPreference } = usePreferences();
  const router = useRouter();
  const { startRouteTransition } = useRouteTransition();
  const setLoading = use(ViewLoadingContext);
  const {
    breakpoints: { s: smallBreak },
  } = useWindowInfo();

  const [row, setRow] = useState<HTMLDivElement | null>(null);
  const [strip, setStrip] = useState<HTMLDivElement | null>(null);
  const ordered = [
    ...tabs.filter((tab) => tab.placement !== 'end'),
    ...tabs.filter((tab) => tab.placement === 'end'),
  ];

  const activeIndex = ordered.findIndex((tab) => tab.active);
  const { hidden, shown } = useOverflowTabs({
    activeIndex,
    count: ordered.length,
    row,
    strip,
  });

  if (tabs.length < 2) return null;

  const open = async (tab: ViewTab, event?: MouseEvent) => {
    if (event && (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0)) return;
    event?.preventDefault();

    if (tab.remember) {
      await setPreference(getLastViewPreferenceKey(collectionSlug), { view: tab.slug });
    }

    await settleSaves();

    if (!tab.active) setLoading(tab);

    void startRouteTransition(() => router.push(tab.href));
  };

  const active = ordered[activeIndex];
  const viewMenu = menuItems?.length ? menuItems : undefined;

  if (smallBreak) {
    return (
      <nav aria-label="Collection views" className={`${baseClass} ${baseClass}--menu`}>
        <Popup
          button={
            <span className={`${baseClass}__menu-button`}>
              {active?.icon}
              <span className={`${baseClass}__label`}>{active?.label ?? ordered[0]?.label}</span>
              <ChevronIcon size={16} />
            </span>
          }
          buttonAriaLabel="Collection views"
          className={`${baseClass}__popup`}
          horizontalAlign="left"
          id="collection-views"
          popupType="menu"
          verticalAlign="bottom"
        >
          <PopupList.ButtonGroup className="popup-button-list--with-icons">
            {ordered.map((tab) => (
              <PopupList.Button
                active={tab.active}
                ariaCurrent={tab.active ? 'page' : undefined}
                icon={tab.icon}
                key={tab.slug}
                onClick={() => void open(tab)}
              >
                {tab.label}
              </PopupList.Button>
            ))}
          </PopupList.ButtonGroup>
          {viewMenu ? (
            <>
              <PopupList.Divider />
              <PopupList.ButtonGroup>{renderItems(viewMenu)}</PopupList.ButtonGroup>
            </>
          ) : null}
        </Popup>
      </nav>
    );
  }

  const tab = (item: ViewTab, measure?: boolean) => {
    const className = [
      `${baseClass}__tab`,
      item.active ? `${baseClass}__tab--active` : '',
      item.placement === 'end' ? `${baseClass}__tab--end` : '',
    ]
      .filter(Boolean)
      .join(' ');

    if (measure) {
      return (
        <span
          className={className.replaceAll(`${baseClass}__tab`, `${baseClass}__measure`)}
          data-measure-tab=""
          key={item.slug}
        >
          {item.icon}
          <span className={`${baseClass}__label`}>{item.label}</span>
          {item.active && viewMenu ? <span className={`${baseClass}__view-menu-room`} /> : null}
        </span>
      );
    }

    return (
      <span
        className={`${baseClass}__item${item.active ? ` ${baseClass}__item--active` : ''}`}
        key={item.slug}
      >
        <a
          aria-current={item.active ? 'page' : undefined}
          className={className}
          href={item.href}
          onClick={(event) => void open(item, event)}
        >
          {item.icon}
          <span className={`${baseClass}__label`}>{item.label}</span>
        </a>
        {item.active && viewMenu ? (
          <Popup
            button={
              <button className={`${baseClass}__view-menu-button fb-slide-none`} type="button">
                <ChevronIcon size={16} />
              </button>
            }
            buttonAriaLabel="View menu"
            buttonType="custom"
            className={`${baseClass}__view-menu`}
            horizontalAlign="left"
            id="view-menu"
            popupType="menu"
            verticalAlign="bottom"
          >
            <PopupList.ButtonGroup>{renderItems(viewMenu)}</PopupList.ButtonGroup>
          </Popup>
        ) : null}
      </span>
    );
  };

  const visible = shown.map((index) => ordered[index]).filter(Boolean);
  const start = visible.filter((item) => item.placement !== 'end');
  const end = visible.filter((item) => item.placement === 'end');
  const overflow = hidden.map((index) => ordered[index]).filter(Boolean);
  const moreLabel = `${overflow.length} more`;

  return (
    <nav aria-label="Collection views" className={baseClass}>
      <div aria-hidden className={`${baseClass}__strip-box`}>
        <div className={`${baseClass}__strip`} ref={setStrip}>
          {ordered.map((item) => tab(item, true))}
          <span className={`${baseClass}__measure`} data-measure-more="">
            <span className={`${baseClass}__label`}>{`${ordered.length} more`}</span>
            <ChevronIcon size={16} />
          </span>
        </div>
      </div>
      <div className={`${baseClass}__row`} ref={setRow}>
        {start.map((item) => tab(item))}
        {end.length || overflow.length ? <span className={`${baseClass}__spacer`} /> : null}
        {end.map((item) => tab(item))}
        {overflow.length ? (
          <Popup
            button={
              <button
                className={`${baseClass}__tab ${baseClass}__more fb-slide-none`}
                type="button"
              >
                <span className={`${baseClass}__label`}>{moreLabel}</span>
                <ChevronIcon size={16} />
              </button>
            }
            buttonAriaLabel={`${moreLabel} views`}
            buttonType="custom"
            className={`${baseClass}__more-popup`}
            horizontalAlign="right"
            id="more-views"
            popupType="menu"
            verticalAlign="bottom"
          >
            <PopupList.ButtonGroup className="popup-button-list--with-icons">
              {overflow.map((item) => (
                <PopupList.Button icon={item.icon} key={item.slug} onClick={() => void open(item)}>
                  {item.label}
                </PopupList.Button>
              ))}
            </PopupList.ButtonGroup>
          </Popup>
        ) : null}
      </div>
    </nav>
  );
}

function renderItems(items: ReactNode[]) {
  return items.map((item, index) => <Fragment key={`view-menu-${index}`}>{item}</Fragment>);
}
