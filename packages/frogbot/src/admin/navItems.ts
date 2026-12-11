import { validateAdminIcon } from './icons.js';
import type { NavItem, NavLink, RootAdminComponents } from './types.js';

/** Whether a `navItems` entry is a link; anything else is a component. */
export function isNavLink(item: NavItem | unknown): item is NavLink {
  return typeof item === 'object' && item !== null && 'label' in item;
}

/** Checks the icon of each static `navItems` link; a function's items are checked as they render. */
export function validateNavItemIcons(navItems: RootAdminComponents['navItems']): void {
  if (!Array.isArray(navItems)) return;

  for (const item of navItems) if (isNavLink(item)) validateAdminIcon(item.icon);
}
