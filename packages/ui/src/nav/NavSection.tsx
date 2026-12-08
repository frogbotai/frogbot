'use client';

import { type ReactNode, useContext, useEffect, useRef, useState } from 'react';

import ChevronDownIcon from '../icons/icons/ChevronDownIcon.js';
import { useNavAdapter } from './adapter.js';
import { SidebarOpenContext } from './sidebarState.js';

export type NavSectionProps = {
  children: ReactNode;
  /** Shown after the title while the section is folded, as `System · 4`. */
  count?: number;
  /** Starts folded until the person opens it; their saved choice wins after that. */
  defaultCollapsed?: boolean;
  /** Opens the section for this visit without saving, such as when the current page is in it. */
  forceOpen?: boolean;
  id: string;
  /** Renders the children on the collapsed rail. Turn it off when they have no icon form. @default true */
  rail?: boolean;
  title: string;
};

type NavSectionPreference = {
  collapsed: boolean;
};

const baseClass = 'fb-nav-section';

const duration = 200;

export function NavSection({
  children,
  count,
  defaultCollapsed = false,
  forceOpen = false,
  id,
  rail = true,
  title,
}: NavSectionProps) {
  const [saved, setSaved] = useState(defaultCollapsed);
  const [hydrated, setHydrated] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [forcedFor, setForcedFor] = useState(forceOpen);
  const collapsed = saved && !(forceOpen && !dismissed);
  const [animating, setAnimating] = useState(false);
  const [contentHidden, setContentHidden] = useState(collapsed);
  const previous = useRef(collapsed);
  const { preferences } = useNavAdapter();
  const { open: sidebarOpen } = useContext(SidebarOpenContext);
  const latestPreferences = useRef(preferences);
  const contentId = `frogbot-nav-section-${id}`;
  const preferenceKey = `frogbot-nav-section:${id}`;

  if (forcedFor !== forceOpen) {
    setForcedFor(forceOpen);
    setDismissed(false);
  }

  useEffect(() => {
    latestPreferences.current = preferences;
  });

  useEffect(() => {
    let current = true;

    void latestPreferences.current.get<NavSectionPreference>(preferenceKey).then((preference) => {
      if (current) {
        setSaved(
          typeof preference?.collapsed === 'boolean' ? preference.collapsed : defaultCollapsed,
        );

        setHydrated(true);
      }
    });

    return () => {
      current = false;
    };
  }, [defaultCollapsed, preferenceKey]);

  useEffect(() => {
    if (previous.current === collapsed) return;

    previous.current = collapsed;

    const wait = hydrated ? duration : 0;

    setAnimating(wait > 0);
    if (!collapsed) setContentHidden(false);

    const timeout = setTimeout(() => {
      setAnimating(false);
      if (collapsed) setContentHidden(true);
    }, wait);

    return () => clearTimeout(timeout);
  }, [collapsed, hydrated]);

  const toggle = () => {
    const nextCollapsed = !collapsed;

    if (nextCollapsed && forceOpen) setDismissed(true);

    setSaved(nextCollapsed);
    void preferences.set<NavSectionPreference>(preferenceKey, { collapsed: nextCollapsed });
  };

  if (!sidebarOpen) {
    if (!rail || collapsed) return null;

    return <section className={`${baseClass} ${baseClass}--rail`}>{children}</section>;
  }

  return (
    <section
      className={[baseClass, collapsed && `${baseClass}--collapsed`].filter(Boolean).join(' ')}
    >
      <button
        aria-controls={contentId}
        aria-expanded={!collapsed}
        className={`${baseClass}__toggle fb-slide-none`}
        disabled={!hydrated}
        onClick={toggle}
        type="button"
      >
        <span className={`${baseClass}__title`}>
          {title}
          {collapsed && count !== undefined && (
            <span className={`${baseClass}__count`}> · {count}</span>
          )}
        </span>
        <ChevronDownIcon className={`${baseClass}__indicator`} size={16} />
      </button>
      <div
        aria-hidden={collapsed}
        className={[
          `${baseClass}__content`,
          !collapsed && `${baseClass}__content--open`,
          animating && `${baseClass}__content--animating`,
        ]
          .filter(Boolean)
          .join(' ')}
        id={contentId}
        style={{ transitionDuration: `${hydrated ? duration : 0}ms` }}
      >
        <div hidden={contentHidden}>
          <div className={`${baseClass}__scroll`}>{children}</div>
        </div>
      </div>
    </section>
  );
}
