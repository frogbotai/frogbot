'use client';

import { type ReactNode, useEffect, useRef, useState } from 'react';

import ChevronDownIcon from '../icons/icons/ChevronDownIcon.js';
import { useNavAdapter } from './adapter.js';
import { NAV_SECTION_PREFERENCE_PREFIX } from './navSectionPreference.js';

export type NavSectionProps = {
  children: ReactNode;
  id: string;
  title: string;
};

type NavSectionPreference = {
  collapsed: boolean;
};

const baseClass = 'fb-nav-section';

const foldDuration = 200;

function duration(): number {
  const reduced =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  return reduced ? 0 : foldDuration;
}

function isCollapsed(preference: unknown): boolean {
  return (
    typeof preference === 'object' &&
    preference !== null &&
    (preference as Partial<NavSectionPreference>).collapsed === true
  );
}

export function NavSection({ children, id, title }: NavSectionProps) {
  const { preferences } = useNavAdapter();
  const preferenceKey = `${NAV_SECTION_PREFERENCE_PREFIX}${id}`;
  const [collapsed, setCollapsed] = useState(() =>
    isCollapsed(preferences.initial?.[preferenceKey]),
  );

  const [hydrated, setHydrated] = useState(false);
  const [animating, setAnimating] = useState(false);
  const [contentHidden, setContentHidden] = useState(collapsed);
  const previous = useRef(collapsed);
  const latestPreferences = useRef(preferences);
  const contentId = `frogbot-nav-section-${id}`;

  useEffect(() => {
    latestPreferences.current = preferences;
  });

  useEffect(() => {
    let current = true;

    void latestPreferences.current.get<NavSectionPreference>(preferenceKey).then((preference) => {
      if (current) {
        setCollapsed(isCollapsed(preference));
        setHydrated(true);
      }
    });

    return () => {
      current = false;
    };
  }, [preferenceKey]);

  useEffect(() => {
    if (previous.current === collapsed) return;

    previous.current = collapsed;

    const wait = hydrated ? duration() : 0;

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
    setCollapsed(nextCollapsed);
    void preferences.set<NavSectionPreference>(preferenceKey, { collapsed: nextCollapsed });
  };

  return (
    <section
      className={[baseClass, collapsed && `${baseClass}--collapsed`].filter(Boolean).join(' ')}
    >
      <button
        aria-controls={contentId}
        aria-expanded={!collapsed}
        className={`${baseClass}__toggle fb-slide-right-1`}
        disabled={!hydrated}
        onClick={toggle}
        type="button"
      >
        <span className={`${baseClass}__title`}>{title}</span>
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
        style={{ transitionDuration: `${hydrated ? duration() : 0}ms` }}
      >
        <div hidden={contentHidden}>
          <div className={`${baseClass}__scroll`}>{children}</div>
        </div>
      </div>
    </section>
  );
}
