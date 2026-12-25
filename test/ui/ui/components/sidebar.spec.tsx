import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import {
  Sidebar,
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from '../../../../packages/ui/src/index';

describe('Sidebar', () => {
  it('toggles from its trigger', () => {
    vi.stubGlobal('matchMedia', () => ({
      addEventListener: vi.fn(),
      matches: false,
      removeEventListener: vi.fn(),
    }));

    render(
      <SidebarProvider>
        <SidebarTrigger />
        <Sidebar>Navigation</Sidebar>
      </SidebarProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Toggle sidebar' }));

    expect(screen.getByText('Navigation').getAttribute('data-closed')).toBe('true');
  });

  it('preserves custom classes', () => {
    vi.stubGlobal('matchMedia', () => ({
      addEventListener: vi.fn(),
      matches: false,
      removeEventListener: vi.fn(),
    }));

    render(
      <SidebarProvider className="provider-custom">
        <Sidebar className="sidebar-custom">Navigation</Sidebar>
        <SidebarInset className="inset-custom" data-testid="inset" />
      </SidebarProvider>,
    );

    expect(screen.getByText('Navigation').classList).toContain('sidebar-custom');
    expect(screen.getByText('Navigation').parentElement?.classList).toContain('provider-custom');
    expect(screen.getByTestId('inset').classList).toContain('inset-custom');
  });

  it('toggles with the platform hotkey', () => {
    vi.stubGlobal('matchMedia', () => ({
      addEventListener: vi.fn(),
      matches: false,
      removeEventListener: vi.fn(),
    }));

    render(
      <SidebarProvider>
        <Sidebar>Navigation</Sidebar>
      </SidebarProvider>,
    );

    fireEvent.keyDown(document, { key: 'b', ctrlKey: true });

    expect(screen.getByText('Navigation').getAttribute('data-closed')).toBe('true');
  });

  it('slides its trigger right like the other disclosure toggles, unless the caller names a slide', () => {
    vi.stubGlobal('matchMedia', () => ({
      addEventListener: vi.fn(),
      matches: false,
      removeEventListener: vi.fn(),
    }));

    render(
      <SidebarProvider>
        <SidebarTrigger />
        <SidebarTrigger className="fb-slide-none" />
      </SidebarProvider>,
    );

    const slides = (element: Element) =>
      [...element.classList].filter((name) => name.startsWith('fb-slide-'));

    const [moving, still] = screen.getAllByRole('button', { name: 'Toggle sidebar' });

    expect(slides(moving)).toEqual(['fb-slide-right-1']);
    expect(slides(still)).toEqual(['fb-slide-none']);
  });
});
