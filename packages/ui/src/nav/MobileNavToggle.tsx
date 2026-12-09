'use client';

import type { Ref } from 'react';

import SidebarLeftIcon from '../icons/icons/SidebarLeftIcon.js';
import type { NavShellState } from './navShellState.js';

export type MobileNavToggleProps = {
  navState: NavShellState;
  onOpen: () => void;
  ref?: Ref<HTMLButtonElement>;
};

export function MobileNavToggle({ navState, onOpen, ref }: MobileNavToggleProps) {
  if (!navState.startsWith('mobile')) return null;

  return (
    <button
      aria-expanded={navState === 'mobile-nav-open'}
      aria-label="Open navigation"
      className="fb-mobile-nav-toggle fb-slide-right-1"
      onClick={onOpen}
      ref={ref}
      type="button"
    >
      <SidebarLeftIcon className="fb-sidebar-toggle-icon" size={20} />
    </button>
  );
}
