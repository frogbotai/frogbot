'use client';

import type { ReactNode } from 'react';

import ChevronLeftIcon from '../../../icons/icons/ChevronLeftIcon.js';
import ProfileIcon from '../../../icons/icons/ProfileIcon.js';
import { AccountMenu, type AccountMenuProps } from '../../../nav/AccountMenu.js';
import { useNavAdapter } from '../../../nav/adapter.js';

export type SettingsNavItem = { href: string; icon: ReactNode; label: string };

export type SettingsNavProps = Pick<AccountMenuProps, 'logout' | 'logoutPath'> & {
  /** The signed-in person's email, shown in the account menu. */
  accountEmail?: string;
  accountHref: string;
  /** The signed-in person's name, shown on the account button; `Account` when absent. */
  accountName?: string;
  afterAccountMenu?: ReactNode;
  backHref: string;
  beforeAccountMenu?: ReactNode;
  items: SettingsNavItem[];
};

/** The longest link that is the path or one of its parents, so a document lights its collection. */
export function getActiveSettingsHref(pathname: string, hrefs: readonly string[]) {
  return hrefs
    .filter((href) => pathname === href || pathname.startsWith(`${href.replace(/\/$/, '')}/`))
    .sort((a, b) => b.length - a.length)[0];
}

/** The Settings sidebar: a way back to the app, the Settings pages and the account menu. */
export function SettingsNav({
  accountEmail,
  accountHref,
  accountName,
  afterAccountMenu,
  backHref,
  beforeAccountMenu,
  items,
  logout,
  logoutPath,
}: SettingsNavProps) {
  const { Link, navigate, pathname } = useNavAdapter();
  const active = getActiveSettingsHref(pathname, [...items.map(({ href }) => href), accountHref]);

  const current = (href: string) => (href === active ? ('page' as const) : undefined);
  const itemClass = (href: string) =>
    `frogbot-settings-nav__item${href === active ? ' frogbot-settings-nav__item--active' : ''}`;

  const renderItem = ({ href, icon, label }: SettingsNavItem) => (
    <Link
      aria-current={current(href)}
      className={`${itemClass(href)} fb-slide-right-1`}
      href={href}
      key={href}
    >
      <span className="frogbot-settings-nav__icon">{icon}</span>
      {label}
    </Link>
  );

  return (
    <div className="frogbot-settings-nav">
      <Link className="frogbot-settings-nav__back fb-slide-left-1" href={backHref}>
        <ChevronLeftIcon size={18} />
        Back to app
      </Link>
      <p className="frogbot-settings-nav__heading">Settings</p>
      <nav aria-label="Settings" className="frogbot-settings-nav__items">
        {items.map(renderItem)}
      </nav>
      <div className="frogbot-settings-nav__footer">
        <AccountMenu
          accountPath={accountHref}
          afterMenuItems={afterAccountMenu}
          beforeMenuItems={beforeAccountMenu}
          email={accountEmail}
          logout={logout}
          logoutPath={logoutPath}
          name={accountName}
          onNavigate={navigate}
        >
          <button
            aria-current={current(accountHref)}
            className={`${itemClass(accountHref)} fb-slide-right-1`}
            type="button"
          >
            <span className="frogbot-settings-nav__icon">
              <ProfileIcon size={18} />
            </span>
            <span className="frogbot-settings-nav__label">{accountName || 'Account'}</span>
          </button>
        </AccountMenu>
      </div>
    </div>
  );
}
