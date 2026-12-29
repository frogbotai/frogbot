import { act, fireEvent, render, screen } from '@testing-library/react';
import { type ReactNode, useState } from 'react';
import { renderToString } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { FrogBotNavClient } from '../../../../../../packages/ui/src/admin/elements/Nav/index.client';
import { SearchNavItem } from '../../../../../../packages/ui/src/admin/elements/SearchNavItem/index.client';

let hydrated = true;
let isMobile = false;
let pathname = '/admin';
const setPreference = vi.fn();
let nav: { navOpen: boolean; setNavOpen: (open: boolean) => void };
const navRef = { current: null };

vi.mock('../../../../../../packages/ui/src/hooks/use-mobile.js', () => ({
  useIsMobile: () => isMobile,
}));

let modalState: Record<string, { isOpen: boolean }> = {};
const closeModal = (slug: string) => {
  modalState = { ...modalState, [slug]: { isOpen: false } };
};

const openModal = vi.fn((slug: string) => {
  modalState = { ...modalState, [slug]: { isOpen: true } };
});

vi.mock('@payloadcms/ui', () => ({
  commandPaletteSlug: 'command-palette',
  Link: ({
    children,
    prefetch: _prefetch,
    ...props
  }: React.ComponentProps<'a'> & { prefetch?: boolean }) => <a {...props}>{children}</a>,
  useAuth: () => ({ user: { email: 'ana@example.com', id: 7 } }),
  useConfig: () => ({
    config: { admin: { avatar: 'default' }, routes: { admin: '/admin', api: '/api' } },
  }),
  useModal: () => ({ closeModal, modalState, openModal }),
  useTranslation: () => ({ t: (key: string) => key }),
  usePathname: () => pathname,
  useRouter: () => ({ push: vi.fn() }),
  useNav: () => ({
    hydrated,
    navOpen: nav.navOpen,
    navRef,
    setNavOpen: nav.setNavOpen,
    shouldAnimate: false,
  }),
  usePreferences: () => ({ getPreference: vi.fn(), setPreference }),
  useRouteTransition: () => ({ startRouteTransition: (fn: () => void) => fn() }),
}));

function Harness({
  CustomAvatar,
  beforeNavLinks,
  initialNavOpen,
  initialOpen,
}: {
  CustomAvatar?: ReactNode;
  beforeNavLinks?: ReactNode;
  initialNavOpen: boolean;
  initialOpen?: boolean;
}) {
  const [navOpen, setNavOpen] = useState(initialNavOpen);
  nav = { navOpen, setNavOpen };

  return (
    <FrogBotNavClient
      CustomAvatar={CustomAvatar}
      accountName="Ana Ruiz"
      accountPath="/admin/account"
      beforeNavLinks={beforeNavLinks}
      homePath="/admin"
      initialOpen={initialOpen}
      items={[{ label: 'Users', path: '/admin/collections/users' }]}
      palette={{
        collections: [],
        rows: [{ group: null, label: 'Users', path: '/admin/collections/users' }],
      }}
      settingsPath="/admin/settings"
    />
  );
}

const shell = () => document.querySelector('.fb-nav-shell') as HTMLElement;
const backdrop = () => document.querySelector('.fb-nav-backdrop');
const openFromPayloadHeader = () => act(() => nav.setNavOpen(true));

describe('FrogBotNavClient', () => {
  beforeEach(() => {
    hydrated = true;
    isMobile = false;
    modalState = {};
    openModal.mockClear();
    pathname = '/admin';
    setPreference.mockReset();
  });

  it('mounts the record palette, which opens with Payload’s Cmd+K', () => {
    const { rerender } = render(<Harness initialNavOpen />);

    expect(document.querySelector('.fb-record-palette-marker')).not.toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();

    modalState = { 'command-palette': { isOpen: true } };
    rerender(<Harness initialNavOpen />);

    expect(screen.getByRole('option', { name: 'Users' })).not.toBeNull();
  });

  it('keeps the header height on the page layout', () => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(private readonly notify: () => void) {}
        observe() {
          this.notify();
        }

        disconnect() {}
      },
    );

    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(56);

    render(
      <div className="template-default" data-testid="layout">
        <Harness initialNavOpen />
        <header className="app-header" />
      </div>,
    );

    expect(screen.getByTestId('layout').style.getPropertyValue('--app-header-height')).toBe('56px');

    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('has no Search item unless a slot adds SearchNavItem', () => {
    render(<Harness initialNavOpen />);

    expect(screen.queryByRole('button', { name: 'Search' })).toBeNull();
  });

  it('opens the palette from SearchNavItem in a slot, with its label and hint while open', () => {
    const { rerender } = render(<Harness beforeNavLinks={<SearchNavItem />} initialNavOpen />);
    const search = screen.getByRole('button', { name: 'Search' });

    expect(search.querySelector('.fb-app-sidebar__label')?.textContent).toBe('Search');
    expect(search.querySelector('.fb-shortcut')?.textContent).toMatch(/^(⌘|Ctrl) \+ K$/);

    fireEvent.click(search);

    expect(openModal).toHaveBeenCalledWith('command-palette');

    rerender(<Harness beforeNavLinks={<SearchNavItem />} initialNavOpen />);

    expect(screen.getByRole('option', { name: 'Users' })).not.toBeNull();
    expect(shell().dataset.navState).toBe('desktop-nav-open');
  });

  it('shows SearchNavItem as an icon with a tooltip on the collapsed rail, and keeps it collapsed', async () => {
    render(
      <Harness beforeNavLinks={<SearchNavItem />} initialNavOpen={false} initialOpen={false} />,
    );

    const search = screen.getByRole('button', { name: 'Search' });

    expect(shell().dataset.navState).toBe('desktop-nav-closed');
    expect(search.querySelector('.fb-app-sidebar__label')).toBeNull();
    expect(search.querySelector('.fb-shortcut')).toBeNull();

    fireEvent.focus(search);

    expect((await screen.findByRole('tooltip')).textContent).toBe('Search');

    fireEvent.click(search);

    expect(openModal).toHaveBeenCalledWith('command-palette');
    expect(shell().dataset.navState).toBe('desktop-nav-closed');
  });

  it('server-renders SearchNavItem without the platform hint, so hydration matches', () => {
    const html = renderToString(<SearchNavItem />);

    expect(html).toContain('aria-label="Search"');
    expect(html).not.toContain('fb-shortcut');
  });

  it('closes the phone drawer when SearchNavItem opens the palette', () => {
    isMobile = true;
    render(<Harness beforeNavLinks={<SearchNavItem />} initialNavOpen={false} />);
    openFromPayloadHeader();

    expect(shell().dataset.navState).toBe('mobile-nav-open');

    fireEvent.click(screen.getByRole('button', { name: 'Search' }));

    expect(openModal).toHaveBeenCalledWith('command-palette');
    expect(shell().dataset.navState).toBe('mobile-nav-closed');
  });

  it("draws the signed-in user's picture as the account icon without a CustomAvatar", () => {
    render(<Harness initialNavOpen />);
    const account = screen.getByRole('button', { name: 'Account' });
    const avatar = account.querySelector<HTMLElement>('.fb-user-avatar');

    expect(avatar?.textContent).toBe('AR');
    expect(avatar?.className).toContain('fb-user-avatar--colored');
    expect(account.querySelector('.lucide-folder-icon')).toBeNull();
  });

  it('uses a CustomAvatar as the account icon', () => {
    render(<Harness CustomAvatar={<img alt="custom avatar" />} initialNavOpen />);
    const account = screen.getByRole('button', { name: 'Account' });

    expect(account.querySelector('img[alt="custom avatar"]')).not.toBeNull();
    expect(account.querySelector('.fb-user-avatar')).toBeNull();
  });

  it('exposes desktop-nav-open and desktop-nav-closed on desktop', () => {
    render(<Harness initialNavOpen />);

    expect(shell().dataset.navState).toBe('desktop-nav-open');

    fireEvent.click(screen.getByRole('button', { name: 'Close sidebar' }));

    expect(shell().dataset.navState).toBe('desktop-nav-closed');
    expect(setPreference).toHaveBeenCalledWith('nav', { open: false }, true);
    expect(backdrop()).toBeNull();
  });

  it('starts closed on mobile and opens as a drawer with a backdrop', () => {
    isMobile = true;
    render(<Harness initialNavOpen />);

    expect(shell().dataset.navState).toBe('mobile-nav-closed');
    expect(backdrop()).toBeNull();
    expect(screen.queryByRole('button', { name: 'Open navigation' })).toBeNull();

    openFromPayloadHeader();

    expect(shell().dataset.navState).toBe('mobile-nav-open');
    expect(backdrop()).not.toBeNull();
  });

  it('closes the drawer from the backdrop, Escape, and navigation', () => {
    isMobile = true;
    const { rerender } = render(<Harness initialNavOpen={false} />);

    openFromPayloadHeader();
    fireEvent.click(backdrop()!);

    expect(shell().dataset.navState).toBe('mobile-nav-closed');

    openFromPayloadHeader();
    fireEvent.keyDown(document, { key: 'Escape' });

    expect(shell().dataset.navState).toBe('mobile-nav-closed');

    openFromPayloadHeader();

    expect(shell().dataset.navState).toBe('mobile-nav-open');

    pathname = '/admin/collections/users';
    act(() => rerender(<Harness initialNavOpen={false} />));

    expect(shell().dataset.navState).toBe('mobile-nav-closed');
  });

  it('marks the shell hydrated only when Payload reports hydration', () => {
    render(<Harness initialNavOpen />);

    expect(shell().dataset.navHydrated).toBe('true');
  });

  it('restores the desktop sidebar when Payload closes the nav', () => {
    render(<Harness initialNavOpen />);

    act(() => nav.setNavOpen(false));

    expect(shell().dataset.navState).toBe('desktop-nav-open');
    expect(nav.navOpen).toBe(true);
    expect(screen.getByRole('button', { name: 'Close sidebar' })).toBeTruthy();
    expect(setPreference).not.toHaveBeenCalled();
  });

  it('keeps a manual desktop collapse when Payload reopens the nav', () => {
    render(<Harness initialNavOpen />);
    fireEvent.click(screen.getByRole('button', { name: 'Close sidebar' }));

    act(() => nav.setNavOpen(true));

    expect(shell().dataset.navState).toBe('desktop-nav-closed');
    expect(nav.navOpen).toBe(false);
  });

  it('starts open on desktop when there is no saved preference', () => {
    hydrated = false;

    render(<Harness initialNavOpen />);

    expect(shell().dataset.navState).toBe('desktop-nav-open');
  });

  it('seeds from Payload state when remounted after hydration', () => {
    render(<Harness initialNavOpen={false} initialOpen />);

    expect(shell().dataset.navState).toBe('desktop-nav-closed');
    expect(nav.navOpen).toBe(false);
  });

  it('leaves Payload state alone until Payload is hydrated', () => {
    hydrated = false;

    render(<Harness initialNavOpen={false} initialOpen />);

    expect(nav.navOpen).toBe(false);
  });

  it('closing the mobile drawer with its close button does not save the preference', async () => {
    isMobile = true;
    render(<Harness initialNavOpen={false} />);
    openFromPayloadHeader();

    fireEvent.click(await screen.findByRole('button', { name: 'Close sidebar' }));

    expect(shell().dataset.navState).toBe('mobile-nav-closed');
    expect(setPreference).not.toHaveBeenCalled();
  });

  it('shows the last desktop choice after resizing from mobile', async () => {
    const { rerender } = render(<Harness initialNavOpen />);

    isMobile = true;
    act(() => rerender(<Harness initialNavOpen />));
    openFromPayloadHeader();
    fireEvent.click(await screen.findByRole('button', { name: 'Close sidebar' }));

    isMobile = false;
    act(() => rerender(<Harness initialNavOpen />));

    expect(shell().dataset.navState).toBe('desktop-nav-open');
    expect(nav.navOpen).toBe(true);
  });

  it('shows the collapsed desktop choice after resizing from an open mobile drawer', () => {
    const { rerender } = render(<Harness initialNavOpen />);
    fireEvent.click(screen.getByRole('button', { name: 'Close sidebar' }));

    isMobile = true;
    act(() => rerender(<Harness initialNavOpen />));
    openFromPayloadHeader();

    isMobile = false;
    act(() => rerender(<Harness initialNavOpen />));

    expect(shell().dataset.navState).toBe('desktop-nav-closed');
    expect(nav.navOpen).toBe(false);
    expect(backdrop()).toBeNull();
  });
});
