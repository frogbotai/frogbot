import type { AdminViewConfig, Config as PayloadConfig } from 'payload';

import type { AttachFrogBot } from '../../config/wrapRequest.js';
import { wrapFieldRequestFunctions } from '../../fields/config/wrapRequestFunctions.js';
import { toPayloadFields } from '../../seams/config.js';
import { isRecord } from '../../utilities/isRecord.js';
import { validateAdminIcon } from '../icons.js';
import type {
  FrogBotComponent,
  NavItem,
  RootAdminComponents,
  RootAdminMetaConfig,
  SettingsEntry,
} from '../types.js';
import type { DashboardConfig } from '../views/types.js';

export function validateAppIcon(appIcon: unknown): void {
  if (appIcon === undefined) return;

  if (
    typeof appIcon !== 'string' ||
    !appIcon.startsWith('/') ||
    !appIcon.endsWith('.png') ||
    appIcon.split(/[/\\]/).includes('..')
  ) {
    throw new Error(
      "[frogbot] admin.meta.appIcon must be a .png path in public/, such as '/app-icon.png'",
    );
  }
}

export function validateWeekStartsOn(weekStartsOn: unknown): void {
  if (weekStartsOn === undefined) return;

  if (
    !Number.isInteger(weekStartsOn) ||
    (weekStartsOn as number) < 0 ||
    (weekStartsOn as number) > 6
  ) {
    throw new Error(
      '[frogbot] admin.weekStartsOn must be a whole number from 0 (Sunday) to 6 (Saturday)',
    );
  }
}

function isHttpsTemplate(template: string): boolean {
  try {
    return template.includes('{host}') && new URL(template).protocol === 'https:';
  } catch {
    return false;
  }
}

export function validateFaviconUrl(faviconUrl: unknown): void {
  if (faviconUrl === undefined || faviconUrl === false) return;

  if (typeof faviconUrl !== 'string' || !isHttpsTemplate(faviconUrl)) {
    throw new Error(
      "[frogbot] admin.chat.faviconUrl must be an https URL containing {host}, such as 'https://icons.duckduckgo.com/ip3/{host}.ico', or false",
    );
  }
}

export function sanitizeSettings(settings: SettingsEntry[] | undefined): SettingsEntry[] {
  if (settings === undefined) return [];
  if (!Array.isArray(settings)) {
    throw new Error('[frogbot] `settings` must be an array.');
  }

  const paths = new Set<string>();

  return settings.map((entry) => {
    if (!isRecord(entry) || typeof entry.path !== 'string') {
      throw new Error('[frogbot] Every settings entry requires a path.');
    }

    const path = entry.path;
    const segments = path.split('/');
    if (
      !path ||
      path !== path.trim() ||
      path.startsWith('/') ||
      path.includes('\\') ||
      path.includes('?') ||
      path.includes('#') ||
      segments.some((segment) => !segment || segment === '.' || segment === '..')
    ) {
      throw new Error(`[frogbot] Settings path '${path}' must be a normalized relative path.`);
    }

    if (paths.has(path)) {
      throw new Error(`[frogbot] Duplicate settings path '${path}'.`);
    }

    paths.add(path);

    validateAdminIcon(entry.icon);

    return entry;
  });
}

function viewTitleText(title: unknown): string | undefined {
  if (typeof title === 'string') {
    return title === '' ? undefined : title;
  }

  if (typeof title === 'object' && title !== null) {
    const { absolute, default: fallback } = title as { absolute?: unknown; default?: unknown };

    if (typeof absolute === 'string' && absolute !== '') return absolute;

    if (typeof fallback === 'string' && fallback !== '') return fallback;
  }

  return undefined;
}

/**
 * The sidebar's top items when `admin.components.navItems` is unset: Search, then New chat, which
 * shows only when the person can chat with an agent. A plugin that adds an item appends to
 * `navItems ?? defaultNavItems`, so the defaults stay.
 */
export const defaultNavItems: readonly NavItem[] = Object.freeze([
  '@frogbotai/ui/admin#SearchNavItem',
  '@frogbotai/ui/admin/rsc#NewChatNavItem',
]);

/**
 * The sidebar's sections when `admin.components.navSections` is unset: Agents, which shows only
 * when the person has an agent page, then Collections.
 */
export const defaultNavSections: readonly FrogBotComponent[] = Object.freeze([
  '@frogbotai/ui/admin/rsc#AgentsSection',
  '@frogbotai/ui/admin/rsc#CollectionsSection',
]);

/** Fills each unset sidebar option with its whole default; a set option is used as is. */
export function navDefaults({
  navItems,
  navSections,
}: Pick<RootAdminComponents, 'navItems' | 'navSections'>): Pick<
  RootAdminComponents,
  'navItems' | 'navSections'
> {
  return {
    navItems: navItems ?? [...defaultNavItems],
    navSections: navSections ?? [...defaultNavSections],
  };
}

type PayloadDashboard = NonNullable<NonNullable<PayloadConfig['admin']>['dashboard']>;

export function wrapDashboard(
  dashboard: DashboardConfig,
  attachFrogBot: AttachFrogBot,
): PayloadDashboard {
  const { defaultLayout, widgets, ...base } = dashboard;
  const rest = {
    ...base,
    widgets: widgets.map(({ fields, ...widget }) => ({
      ...widget,
      ...(fields ? { fields: toPayloadFields(wrapFieldRequestFunctions(fields)) } : {}),
    })),
  };

  if (typeof defaultLayout !== 'function') {
    return { ...rest, ...(defaultLayout ? { defaultLayout } : {}) };
  }

  return {
    ...rest,
    defaultLayout: async ({ req }) => defaultLayout({ req: await attachFrogBot(req) }),
  };
}

export const CREATE_FIRST_USER_VIEW: AdminViewConfig = {
  Component: '@frogbotai/ui/admin/rsc#CreateFirstUserView',
};

/** Each agent's chat page, at `/agents/<slug>` and `/agents/<slug>/<chatId>`. */
export const AGENTS_VIEW: AdminViewConfig = {
  Component: '@frogbotai/ui/admin/rsc#AgentView',
  exact: false,
  path: '/agents',
};

export const SETTINGS_VIEW: AdminViewConfig = {
  Component: '@frogbotai/ui/admin/rsc#SettingsView',
  exact: false,
  path: '/settings',
  meta: { title: 'Settings' },
};

/** Whether a `views.settings` entry is FrogBot's Settings view, which `admin.settings` collections move into. */
export function isFrogBotSettingsView(view: { Component?: unknown } | undefined): boolean {
  return view?.Component === SETTINGS_VIEW.Component;
}

export function fillViewMeta(
  view: AdminViewConfig,
  adminMeta: RootAdminMetaConfig,
): AdminViewConfig {
  const meta: RootAdminMetaConfig =
    typeof view.meta === 'object' && view.meta !== null && !Array.isArray(view.meta)
      ? view.meta
      : {};

  const ownText = viewTitleText(meta.title ?? adminMeta.title);
  const own = ownText !== undefined;
  const text = ownText ?? adminMeta.openGraph?.siteName ?? 'FrogBot';
  const restMeta = { ...meta };

  if (!own) delete restMeta.title;

  return {
    ...view,
    meta: {
      ...(own ? {} : { title: text, titleSuffix: meta.titleSuffix ?? '' }),
      ...(meta.description === undefined && adminMeta.description === undefined
        ? { description: text }
        : {}),
      ...(meta.keywords === undefined && adminMeta.keywords === undefined
        ? { keywords: text }
        : {}),
      ...restMeta,
      openGraph: {
        ...(meta.openGraph?.title === undefined && adminMeta.openGraph?.title === undefined
          ? { title: text }
          : {}),
        ...meta.openGraph,
      },
    },
  };
}
