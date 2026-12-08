'use client';

import SidebarLeftIcon from '../icons/icons/SidebarLeftIcon.js';
import type { NavShellState } from './navShellState.js';

export type MobileNavToggleProps = {
  navState: NavShellState;
  onOpen: () => void;
};

export function MobileNavToggle({ navState, onOpen }: MobileNavToggleProps) {
  if (!navState.startsWith('mobile')) return null;

  return (
    <button
      aria-expanded={navState === 'mobile-nav-open'}
      aria-label="Open navigation"
      className="fb-mobile-nav-toggle fb-slide-right-1"
      onClick={onOpen}
      type="button"
    >
      <SidebarLeftIcon className="fb-sidebar-toggle-icon" size={20} />
    </button>
  );
}
