import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { NavAdapterProvider } from '../../../../packages/ui/src/nav/adapter';
import { NavSection as Section } from '../../../../packages/ui/src/nav/NavSection';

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

  it('server-renders a saved-collapsed section collapsed', () => {
    const html = renderToString(
      <NavAdapterProvider
        preferences={{
          get: getPreference,
          initial: { 'frogbot-nav-section:recents': { collapsed: true } },
          set: setPreference,
        }}
      >
        <Section id="recents" title="Recents">
          <span>Latest thread</span>
        </Section>
      </NavAdapterProvider>,
    );

    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('fb-nav-section--collapsed');
    expect(html).not.toContain('fb-nav-section__content--open');
    expect(html).toMatch(/<div hidden="">/);
  });

  it('stays collapsed while the client reads the saved preference', () => {
    getPreference.mockReturnValue(new Promise(() => {}));

    render(
      <NavAdapterProvider
        preferences={{
          get: getPreference,
          initial: { 'frogbot-nav-section:recents': { collapsed: true } },
          set: setPreference,
        }}
      >
        <Section id="recents" title="Recents">
          <span>Latest thread</span>
        </Section>
      </NavAdapterProvider>,
    );

    expect(
      screen.getByRole('button', { name: 'Recents', hidden: true }).getAttribute('aria-expanded'),
    ).toBe('false');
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
});
