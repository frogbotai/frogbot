import { fireEvent, render, screen } from '@testing-library/react';
import { useRef, useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { NavAdapterProvider } from '../../../../packages/ui/src/nav/adapter';
import { NavShell } from '../../../../packages/ui/src/nav/NavShell';
import { useDrawerModal } from '../../../../packages/ui/src/nav/useDrawerModal';

let isMobile = false;

vi.mock('../../../../packages/ui/src/hooks/use-mobile.js', () => ({
  useIsMobile: () => isMobile,
}));

const shell = () => document.querySelector('.fb-nav-shell') as HTMLElement;

describe('NavShell', () => {
  beforeEach(() => {
    isMobile = false;
  });

  it('starts open on desktop without a host, and saves a collapse to the preferences', () => {
    const set = vi.fn();

    render(
      <NavAdapterProvider preferences={{ get: () => Promise.resolve(undefined), set }}>
        <NavShell homePath="/" navItems={[{ label: 'Providers', path: '/providers' }]} />
      </NavAdapterProvider>,
    );

    expect(shell().dataset.navState).toBe('desktop-nav-open');
    expect(shell().dataset.navHydrated).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: 'Close sidebar' }));

    expect(shell().dataset.navState).toBe('desktop-nav-closed');
    expect(set).toHaveBeenCalledWith('nav', { open: false });
  });

  it('is a drawer on mobile that opens from its toggle and closes with Escape and the backdrop', () => {
    isMobile = true;
    render(<NavShell homePath="/" />);

    expect(shell().dataset.navState).toBe('mobile-nav-closed');

    fireEvent.click(screen.getByRole('button', { name: 'Open navigation' }));

    expect(shell().dataset.navState).toBe('mobile-nav-open');

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(shell().dataset.navState).toBe('mobile-nav-closed');

    fireEvent.click(screen.getByRole('button', { name: 'Open navigation' }));
    fireEvent.click(document.querySelector('.fb-nav-backdrop')!);

    expect(shell().dataset.navState).toBe('mobile-nav-closed');
  });

  it('draws its children in place of the sidebar, never collapsed on desktop even when saved closed', () => {
    render(
      <NavShell homePath="/" initialOpen={false}>
        <nav aria-label="Settings">Settings items</nav>
      </NavShell>,
    );

    expect(shell().dataset.navState).toBe('desktop-nav-open');
    expect(screen.getByRole('navigation', { name: 'Settings' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Close sidebar' })).toBeNull();
  });

  it("keeps the host's open state at the saved value while children replace the sidebar", () => {
    const setOpen = vi.fn();

    render(
      <NavAdapterProvider drawer={{ hydrated: true, open: true, setOpen }}>
        <NavShell homePath="/" initialOpen={false}>
          <nav aria-label="Settings">Settings items</nav>
        </NavShell>
      </NavAdapterProvider>,
    );

    expect(shell().dataset.navState).toBe('desktop-nav-open');
    expect(setOpen).toHaveBeenCalledWith(false);
    expect(setOpen).not.toHaveBeenCalledWith(true);
  });

  it('opens and closes its children as the mobile drawer', () => {
    isMobile = true;

    render(
      <NavShell homePath="/">
        <nav aria-label="Settings">Settings items</nav>
      </NavShell>,
    );

    expect(shell().dataset.navState).toBe('mobile-nav-closed');

    fireEvent.click(screen.getByRole('button', { name: 'Open navigation' }));

    expect(shell().dataset.navState).toBe('mobile-nav-open');

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(shell().dataset.navState).toBe('mobile-nav-closed');
  });

  it('makes the open drawer a modal: dialog role, focus, Tab trap, scroll lock, focus return', async () => {
    isMobile = true;

    render(<NavShell homePath="/" navItems={[{ label: 'Providers', path: '/providers' }]} />);

    const toggle = screen.getByRole('button', { name: 'Open navigation' });

    expect(shell().getAttribute('role')).toBeNull();

    toggle.focus();
    fireEvent.click(toggle);

    expect(shell().getAttribute('role')).toBe('dialog');
    expect(shell().getAttribute('aria-modal')).toBe('true');
    expect(shell().getAttribute('aria-label')).toBe('Navigation');
    expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Providers' }));
    expect(document.documentElement.style.overflow).toBe('hidden');

    const home = screen.getByRole('link', { name: 'Home' });
    const providers = screen.getByRole('link', { name: 'Providers' });

    await screen.findByRole('button', { name: 'Close sidebar' });
    fireEvent.keyDown(document, { key: 'Tab' });

    expect(document.activeElement).toBe(home);

    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });

    expect(document.activeElement).toBe(providers);

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(shell().dataset.navState).toBe('mobile-nav-closed');
    expect(document.documentElement.style.overflow).toBe('');
    expect(document.activeElement).toBe(toggle);
  });

  it('returns focus to its toggle when the tap that opened the drawer left focus on the body', () => {
    isMobile = true;

    render(<NavShell homePath="/" navItems={[{ label: 'Providers', path: '/providers' }]} />);

    const toggle = screen.getByRole('button', { name: 'Open navigation' });

    (document.activeElement as HTMLElement | null)?.blur();
    fireEvent.click(toggle);

    expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Providers' }));

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(document.activeElement).toBe(toggle);
  });

  it("returns focus to the host's toggle when the host owns the drawer", () => {
    isMobile = true;

    const hostToggle = document.createElement('button');

    document.body.append(hostToggle);

    function Host() {
      const [open, setOpen] = useState(false);

      return (
        <NavAdapterProvider drawer={{ hydrated: true, open, setOpen, toggle: () => hostToggle }}>
          <button onClick={() => setOpen(true)} type="button">
            Host open
          </button>
          <NavShell homePath="/" navItems={[{ label: 'Providers', path: '/providers' }]} />
        </NavAdapterProvider>
      );
    }

    render(<Host />);

    (document.activeElement as HTMLElement | null)?.blur();
    fireEvent.click(screen.getByRole('button', { name: 'Host open' }));

    expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Providers' }));

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(document.activeElement).toBe(hostToggle);

    hostToggle.remove();
  });

  it('leaves focus alone when a saved open drawer closes as the page loads on a phone', () => {
    isMobile = true;

    const hostToggle = document.createElement('button');
    const focus = HTMLElement.prototype.focus;

    document.body.append(hostToggle);

    const hidden = vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (
      this: HTMLElement,
      options?: FocusOptions,
    ) {
      if (!this.closest('.fb-nav-shell:not([data-nav-hydrated])')) focus.call(this, options);
    });

    function Host() {
      const [open, setOpen] = useState(true);

      return (
        <NavAdapterProvider drawer={{ hydrated: false, open, setOpen, toggle: () => hostToggle }}>
          <NavShell homePath="/" navItems={[{ label: 'Providers', path: '/providers' }]} />
        </NavAdapterProvider>
      );
    }

    (document.activeElement as HTMLElement | null)?.blur();
    render(<Host />);

    expect(shell().dataset.navState).toBe('mobile-nav-closed');
    expect(document.activeElement).toBe(document.body);

    hidden.mockRestore();
    hostToggle.remove();
  });

  it('leaves the mobile toggle to a host that owns the drawer', () => {
    isMobile = true;
    const setOpen = vi.fn();

    render(
      <NavAdapterProvider drawer={{ hydrated: true, open: false, setOpen }}>
        <NavShell homePath="/" />
      </NavAdapterProvider>,
    );

    expect(shell().dataset.navState).toBe('mobile-nav-closed');
    expect(screen.queryByRole('button', { name: 'Open navigation' })).toBeNull();
  });

  it("navigates through the adapter and marks the adapter's path active", () => {
    const navigate = vi.fn();

    render(
      <NavAdapterProvider navigate={navigate} pathname="/providers">
        <NavShell homePath="/" navItems={[{ label: 'Providers', path: '/providers' }]} />
      </NavAdapterProvider>,
    );

    const item = screen.getByRole('link', { name: 'Providers' });

    expect(item.className).toContain('fb-app-sidebar__item--active');

    fireEvent.click(item);

    expect(navigate).toHaveBeenCalledWith('/providers');
  });

  it('has no account menu without an account path', () => {
    render(<NavShell homePath="/" />);

    expect(screen.queryByRole('button', { name: 'Account' })).toBeNull();
  });
});

function DrawerHarness({ links }: { links: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);

  useDrawerModal({
    active: open,
    onClose: () => setOpen(false),
    ref,
    toggle: () => toggle.current,
  });

  return (
    <>
      <button onClick={() => setOpen(true)} ref={toggle} type="button">
        Menu
      </button>
      <aside ref={ref}>
        {links ? <a href="/providers">Providers</a> : <span>Nothing to focus</span>}
      </aside>
    </>
  );
}

describe('useDrawerModal focus return', () => {
  const menu = () => screen.getByRole('button', { name: 'Menu' });

  it('returns focus to the toggle after a Safari-style tap opens a drawer with nothing focusable', () => {
    render(<DrawerHarness links={false} />);

    (document.activeElement as HTMLElement | null)?.blur();
    fireEvent.click(menu());

    expect(document.activeElement).toBe(document.body);

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(document.activeElement).toBe(menu());
  });

  it('returns focus to the toggle when focus entered the drawer by Tab after opening', () => {
    render(<DrawerHarness links />);
    const link = screen.getByRole('link', { name: 'Providers' });
    const focus = link.focus.bind(link);
    let blocked = true;

    link.focus = (options?: FocusOptions) => {
      if (!blocked) focus(options);
    };

    (document.activeElement as HTMLElement | null)?.blur();
    fireEvent.click(menu());

    expect(document.activeElement).toBe(document.body);

    blocked = false;
    fireEvent.keyDown(document, { key: 'Tab' });

    expect(document.activeElement).toBe(link);

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(document.activeElement).toBe(menu());
  });
});
