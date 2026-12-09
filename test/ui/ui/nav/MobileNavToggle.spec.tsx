import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { MobileNavToggle } from '../../../../packages/ui/src/nav/MobileNavToggle';

describe('MobileNavToggle', () => {
  it('opens the drawer while it is closed', () => {
    const onOpen = vi.fn();
    render(<MobileNavToggle navState="mobile-nav-closed" onOpen={onOpen} />);

    fireEvent.click(screen.getByRole('button', { name: 'Open navigation' }));

    expect(onOpen).toHaveBeenCalledOnce();
  });

  it('draws the sidebar icon', () => {
    render(<MobileNavToggle navState="mobile-nav-closed" onOpen={vi.fn()} />);

    expect(
      screen
        .getByRole('button', { name: 'Open navigation' })
        .querySelector('.lucide-sidebar-left-icon.fb-sidebar-toggle-icon'),
    ).not.toBeNull();
  });

  it('stays mounted while the drawer is open, so focus can return to it', () => {
    render(<MobileNavToggle navState="mobile-nav-open" onOpen={vi.fn()} />);

    expect(
      screen.getByRole('button', { name: 'Open navigation' }).getAttribute('aria-expanded'),
    ).toBe('true');
  });

  it.each(['desktop-nav-open', 'desktop-nav-closed'] as const)(
    'is absent in the %s state',
    (navState) => {
      render(<MobileNavToggle navState={navState} onOpen={vi.fn()} />);

      expect(screen.queryByRole('button', { name: 'Open navigation' })).toBeNull();
    },
  );
});
