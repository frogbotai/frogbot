import type { IconName, NavItemsArgs, RootAdminComponents } from 'frogbot';
import { adminIconNames, isNavLink, rewritePayloadComponent } from 'frogbot/internal';
import type { ImportMap, PayloadComponent, SanitizedConfig } from 'payload';
import { parsePayloadComponent } from 'payload/shared';

import type { NavConfigItem } from './buildNavModel.js';

/** One top item: a link, or a component the sidebar renders in its place. */
export type NavResolvedItem = NavConfigItem | PayloadComponent;

export type ResolveNavItemsArgs = {
  config: SanitizedConfig;
  importMap: ImportMap;
} & NavItemsArgs;

function isMapped(icon: unknown, importMap: ImportMap): boolean {
  if (typeof icon !== 'object' && (typeof icon !== 'string' || !icon.includes('#'))) return false;

  const parsed = parsePayloadComponent(icon as PayloadComponent);

  return Boolean(parsed && importMap[`${parsed.path}#${parsed.exportName}`]);
}

function validateItem(item: unknown, index: number, importMap: ImportMap): NavResolvedItem {
  const at = `[frogbot] admin.components.navItems returned an invalid item at index ${index}`;

  if (!isNavLink(item)) {
    if (!isMapped(item, importMap)) {
      throw new Error(
        `${at}: ${JSON.stringify(item)} is neither a { label, path } link nor a component path in the import map.`,
      );
    }

    return item as PayloadComponent;
  }

  const value = item as { icon?: unknown; label?: unknown; path?: unknown };

  if (typeof value.label !== 'string' || !value.label) {
    throw new Error(`${at}: it needs a label.`);
  }

  if (typeof value.path !== 'string' || !value.path) {
    throw new Error(`${at} ('${value.label}'): it needs a path.`);
  }

  const icon = rewritePayloadComponent(value.icon);
  const isName = typeof icon === 'string' && adminIconNames.includes(icon as IconName);

  if (icon && !isName && !isMapped(icon, importMap)) {
    throw new Error(
      `${at} ('${value.label}'): icon ${JSON.stringify(value.icon)} is neither a built-in icon name nor a component path in the import map.`,
    );
  }

  return (icon ? { ...value, icon } : value) as NavConfigItem;
}

/** The sidebar's top items for this render: the static `navItems`, or the function's validated result. */
export async function resolveNavItems({
  config,
  importMap,
  ...args
}: ResolveNavItemsArgs): Promise<NavResolvedItem[]> {
  const navItems = (config.admin.components as RootAdminComponents | undefined)?.navItems;

  if (typeof navItems !== 'function') return (navItems ?? []) as NavResolvedItem[];

  const items: unknown = await navItems(args);

  if (!Array.isArray(items)) {
    throw new Error('[frogbot] admin.components.navItems must return an array of nav items.');
  }

  return items.map((item, index) => validateItem(item, index, importMap));
}
