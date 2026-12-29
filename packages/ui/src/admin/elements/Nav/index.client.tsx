'use client';

import {
  Link,
  useAuth,
  useNav,
  usePathname,
  usePreferences,
  useRouter,
  useRouteTransition,
} from '@payloadcms/ui';
import { PREFERENCE_KEYS } from 'payload/shared';
import type { MouseEvent, ReactNode } from 'react';

import { UserAvatar } from '../../../components/user-avatar.js';
import { NavAdapterProvider, type NavLinkProps } from '../../../nav/adapter.js';
import { NavShell, type NavShellProps } from '../../../nav/NavShell.js';
import { useUserAvatar } from '../../utilities/useUserAvatar.js';
import { pendingSaves, settleSaves } from '../../views/records/saveRecord.js';
import { ChatDetailSetting } from '../ChatDetailSetting/index.client.js';
import type { PaletteModel } from '../CommandPalette/buildPaletteModel.js';
import { RecordPalette } from '../CommandPalette/index.client.js';
import { SettingsNav, type SettingsNavProps } from '../SettingsNav/index.client.js';
import { HeaderToggleIcon, headerToggleSelector } from './HeaderToggleIcon.js';
import { useHeaderHeight } from './useHeaderHeight.js';

export type FrogBotNavClientProps = Omit<
  NavShellProps,
  'accountIcon' | 'children' | 'navItems' | 'scrollClassName'
> & {
  accountPath: string;
  /** Chat is on, so the account page offers the chat detail level. */
  chatDetail?: boolean;
  CustomAvatar?: ReactNode;
  /** Saved nav section states read on the server, by preference key. */
  initialPreferences?: Readonly<Record<string, unknown>>;
  items: NonNullable<NavShellProps['navItems']>;
  palette: PaletteModel;
  settingsPath: string;
};

export type FrogBotSettingsNavClientProps = SettingsNavProps & {
  /** Chat is on, so the account page offers the chat detail level. */
  chatDetail?: boolean;
  initialOpen?: boolean;
  initialWidth?: number;
  palette: PaletteModel;
};

function isPlainClick(event: MouseEvent<HTMLAnchorElement>): boolean {
  return (
    event.button === 0 &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey &&
    !event.currentTarget.target
  );
}

function PayloadLink({ onClick, ...props }: NavLinkProps) {
  const router = useRouter();
  const { startRouteTransition } = useRouteTransition();

  return (
    <Link
      {...props}
      onClick={(event: MouseEvent<HTMLAnchorElement>) => {
        onClick?.(event);
        if (event.defaultPrevented || !pendingSaves.pending() || !isPlainClick(event)) return;
        event.preventDefault();
        void settleSaves().then(() => startRouteTransition(() => router.push(props.href)));
      }}
      prefetch={false}
    />
  );
}

function PayloadNavAdapter({
  chatDetail = false,
  children,
  initialPreferences,
}: {
  chatDetail?: boolean;
  children: ReactNode;
  initialPreferences?: Readonly<Record<string, unknown>>;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { getPreference, setPreference } = usePreferences();
  const { startRouteTransition } = useRouteTransition();
  const { hydrated, navOpen, navRef, setNavOpen } = useNav();

  useHeaderHeight(navRef);

  return (
    <NavAdapterProvider
      Link={PayloadLink}
      drawer={{
        hydrated,
        open: navOpen,
        ref: navRef,
        setOpen: setNavOpen,
        toggle: () => document.querySelector<HTMLElement>(headerToggleSelector),
      }}
      navigate={(path) => {
        void settleSaves().then(() => {
          if (/^https?:\/\//.test(path)) window.location.assign(path);
          else void startRouteTransition(() => router.push(path));
        });
      }}
      pathname={pathname}
      preferences={{
        get: (key) => getPreference(key),
        initial: initialPreferences,
        set: (key, value) => setPreference(key, value, key === PREFERENCE_KEYS.NAV),
      }}
    >
      {children}
      <HeaderToggleIcon pathname={pathname} />
      {chatDetail ? <ChatDetailSetting pathname={pathname} /> : null}
    </NavAdapterProvider>
  );
}

function AccountAvatar({ name }: { name?: string }) {
  const { user } = useAuth();
  const picture = useUserAvatar();

  return <UserAvatar {...picture(user ?? {})} name={name} size={24} />;
}

/** FrogBot's sidebar on Payload's router, preferences and nav state. */
export function FrogBotNavClient({
  CustomAvatar,
  chatDetail,
  initialPreferences,
  items,
  palette,
  ...props
}: FrogBotNavClientProps) {
  return (
    <PayloadNavAdapter chatDetail={chatDetail} initialPreferences={initialPreferences}>
      <NavShell
        {...props}
        accountIcon={
          CustomAvatar !== undefined ? CustomAvatar : <AccountAvatar name={props.accountName} />
        }
        navItems={items}
        scrollClassName="nav__scroll"
      />
      <RecordPalette {...palette} />
    </PayloadNavAdapter>
  );
}

/** The Settings sidebar in the same shell and drawer as FrogBot's sidebar. */
export function FrogBotSettingsNavClient({
  chatDetail,
  initialOpen,
  initialWidth,
  palette,
  ...settings
}: FrogBotSettingsNavClientProps) {
  return (
    <PayloadNavAdapter chatDetail={chatDetail}>
      <NavShell
        homePath={settings.backHref}
        initialOpen={initialOpen}
        initialWidth={initialWidth}
        scrollClassName="nav__scroll"
      >
        <SettingsNav {...settings} />
      </NavShell>
      <RecordPalette {...palette} />
    </PayloadNavAdapter>
  );
}
