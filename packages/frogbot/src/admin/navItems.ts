import { validateAdminIcon } from './icons.js';
import type { FrogBotComponent, NavItem, NavLink, RootAdminComponents } from './types.js';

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

const COMPONENT_KEYS = new Set(['clientProps', 'exportName', 'path', 'serverProps']);

/** Whether a `navItems` entry is a link; anything else is a component. */
export function isNavLink(item: NavItem | unknown): item is NavLink {
  return typeof item === 'object' && item !== null && 'label' in item;
}

/**
 * Checks each static `navItems` entry: a link needs a label, a path and a known icon, and an object
 * with any key a component can't have is a link. A function's items are checked as they render.
 */
export function validateNavItems(navItems: RootAdminComponents['navItems']): void {
  if (!Array.isArray(navItems)) return;

  navItems.forEach((item: unknown, index) => {
    if (typeof item !== 'object' || item === null) return;

    const at = `[frogbot] admin.components.navItems: the entry at index ${index}`;
    const isLink = isNavLink(item) || Object.keys(item).some((key) => !COMPONENT_KEYS.has(key));

    if (!isLink) return;

    const { icon, label, path } = item as { icon?: unknown; label?: unknown; path?: unknown };

    if (typeof label !== 'string' || !label) throw new Error(`${at} is a link without a label.`);
    if (typeof path !== 'string' || !path) throw new Error(`${at} ('${label}') needs a path.`);

    validateAdminIcon(icon);
  });
}
