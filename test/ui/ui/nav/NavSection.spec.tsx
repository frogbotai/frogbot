import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { NavAdapterProvider } from '../../../../packages/ui/src/nav/adapter';
import { NavSection as Section } from '../../../../packages/ui/src/nav/NavSection';
import { SidebarOpenContext } from '../../../../packages/ui/src/nav/sidebarState';

const getPreference = vi.fn();
const setPreference = vi.fn();

function NavSection(props: React.ComponentProps<typeof Section>) {
  return (
    <NavAdapterProvider preferences={{ get: getPreference, set: setPreference }}>
      <Section {...props} />
    </NavAdapterProvider>
  );
}

describe('NavSection', () => {
  beforeEach(() => {
    getPreference.mockReset();
    setPreference.mockReset();
  });

  it('restores and persists its collapsed state', async () => {
    getPreference.mockResolvedValue({ collapsed: true });

    render(
      <NavSection id="collections" title="Collections">
        <span>Users</span>
      </NavSection>,
    );

    const toggle = screen.getByRole('button', { name: 'Collections' });
    await waitFor(() => expect(toggle.getAttribute('aria-expanded')).toBe('false'));

    expect(getPreference).toHaveBeenCalledWith('frogbot-nav-section:collections');

    fireEvent.click(toggle);

    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(setPreference).toHaveBeenCalledWith('frogbot-nav-section:collections', {
      collapsed: false,
    });
  });

  it('keeps a toggle while the host re-renders with new preferences', async () => {
    getPreference.mockResolvedValue({ collapsed: false });

    const { rerender } = render(
      <NavSection id="recents" title="Recents">
        <span>Latest thread</span>
      </NavSection>,
    );

    const toggle = screen.getByRole<HTMLButtonElement>('button', { name: 'Recents' });
    await waitFor(() => expect(toggle.disabled).toBe(false));

    fireEvent.click(toggle);

    rerender(
      <NavSection id="recents" title="Recents">
        <span>Latest thread</span>
      </NavSection>,
    );

    await Promise.resolve();

    expect(getPreference).toHaveBeenCalledTimes(1);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
  });

  it('renders an accessible scroll region', async () => {
    getPreference.mockResolvedValue(null);
    const { container } = render(
      <NavSection id="recents" title="Recents">
        <span>Latest thread</span>
      </NavSection>,
    );

    await waitFor(() =>
      expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Recents' }).disabled).toBe(
        false,
      ),
    );

    expect(container.querySelector('.fb-nav-section__scroll')?.textContent).toBe('Latest thread');
  });

  it('starts folded with its count when defaultCollapsed and nothing is saved', async () => {
    getPreference.mockResolvedValue(null);

    render(
      <NavSection count={4} defaultCollapsed id="collections-system" title="System">
        <span>Audit Logs</span>
      </NavSection>,
    );

    const toggle = screen.getByRole<HTMLButtonElement>('button', { name: 'System · 4' });

    expect(toggle.getAttribute('aria-expanded')).toBe('false');

    await waitFor(() => expect(toggle.disabled).toBe(false));

    expect(toggle.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(toggle);

    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(toggle.textContent).toBe('System');
    expect(setPreference).toHaveBeenCalledWith('frogbot-nav-section:collections-system', {
      collapsed: false,
    });
  });

  it('lets a saved open choice win over defaultCollapsed', async () => {
    getPreference.mockResolvedValue({ collapsed: false });

    render(
      <NavSection defaultCollapsed id="collections-system" title="System">
        <span>Audit Logs</span>
      </NavSection>,
    );

    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'System' }).getAttribute('aria-expanded')).toBe(
        'true',
      ),
    );
  });

  it('opens for forceOpen without saving, and folds again when it ends', async () => {
    getPreference.mockResolvedValue({ collapsed: true });

    const { rerender } = render(
      <NavSection count={4} forceOpen id="collections-system" title="System">
        <span>Audit Logs</span>
      </NavSection>,
    );

    const toggle = screen.getByRole<HTMLButtonElement>('button', { name: 'System' });
    await waitFor(() => expect(toggle.disabled).toBe(false));

    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(setPreference).not.toHaveBeenCalled();

    rerender(
      <NavSection count={4} id="collections-system" title="System">
        <span>Audit Logs</span>
      </NavSection>,
    );

    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(setPreference).not.toHaveBeenCalled();
  });

  it('closes a forced-open section by hand for the rest of the visit', async () => {
    getPreference.mockResolvedValue({ collapsed: true });

    render(
      <NavSection forceOpen id="collections-system" title="System">
        <span>Audit Logs</span>
      </NavSection>,
    );

    const toggle = screen.getByRole<HTMLButtonElement>('button', { name: 'System' });
    await waitFor(() => expect(toggle.disabled).toBe(false));

    fireEvent.click(toggle);

    expect(toggle.getAttribute('aria-expanded')).toBe('false');
  });

  it('shows only its children on the collapsed rail, and nothing when folded or rail is off', async () => {
    getPreference.mockResolvedValue({ collapsed: false });

    const rail = (node: React.ReactNode) => (
      <SidebarOpenContext value={{ labelsVisible: false, open: false }}>{node}</SidebarOpenContext>
    );

    const { container, rerender } = render(
      rail(
        <NavSection id="collections" title="Collections">
          <span>Tasks</span>
        </NavSection>,
      ),
    );

    await waitFor(() => expect(container.textContent).toBe('Tasks'));

    expect(screen.queryByRole('button')).toBeNull();

    rerender(
      rail(
        <NavSection id="recents" rail={false} title="Recents">
          <span>Latest thread</span>
        </NavSection>,
      ),
    );

    await waitFor(() => expect(container.textContent).toBe(''));

    getPreference.mockResolvedValue({ collapsed: true });

    rerender(
      rail(
        <NavSection id="collections-system" title="System">
          <span>Audit Logs</span>
        </NavSection>,
      ),
    );

    await waitFor(() => expect(container.textContent).toBe(''));
  });
});
