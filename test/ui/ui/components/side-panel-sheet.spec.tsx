import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  type SidePanelContextValue,
  SidePanelHost,
  SidePanelProvider,
  useSidePanel,
} from '../../../../packages/ui/src/index';

let panel: SidePanelContextValue;

function Capture() {
  panel = useSidePanel()!;

  return null;
}

function renderShell() {
  return render(
    <SidePanelProvider param={false}>
      <Capture />
      <main>
        <button type="button">Open report</button>
      </main>
      <SidePanelHost label="Chat panel">
        <button type="button">Close</button>
      </SidePanelHost>
    </SidePanelProvider>,
  );
}

function stubSheet(matches: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({ addEventListener: vi.fn(), matches, removeEventListener: vi.fn() })),
  );
}

const file = { id: 'asset:12', kind: 'file', label: 'report.pdf' };

describe('side panel host: sheet focus and resize bounds', () => {
  beforeEach(() => window.localStorage.clear());

  afterEach(() => vi.unstubAllGlobals());

  it('moves focus into the sheet, keeps the page behind out of reach, and gives focus back', () => {
    stubSheet(true);
    renderShell();

    const opener = screen.getByRole('button', { name: 'Open report' });
    const main = screen.getByRole('main');

    opener.focus();
    act(() => void panel.open(file));

    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Close' }));
    expect(main.hasAttribute('inert')).toBe(true);

    act(() => panel.close());

    expect(main.hasAttribute('inert')).toBe(false);
    expect(document.activeElement).toBe(opener);
  });

  it('is a vertical separator that stops at the width the page shows, 70% of the shell', () => {
    stubSheet(false);

    const { container } = renderShell();

    Object.defineProperty(container, 'clientWidth', { configurable: true, value: 1100 });
    act(() => void panel.open(file));

    const handle = screen.getByRole('separator', { name: 'Resize panel' });

    expect(handle.getAttribute('aria-orientation')).toBe('vertical');
    expect(handle.getAttribute('aria-valuenow')).toBe('480');

    for (let press = 0; press < 12; press += 1) {
      fireEvent.keyDown(handle, { key: 'ArrowLeft', shiftKey: true });
    }

    expect(handle.getAttribute('aria-valuenow')).toBe('770');
    expect(handle.getAttribute('aria-valuemax')).toBe('770');

    fireEvent.keyDown(handle, { key: 'ArrowRight' });

    expect(handle.getAttribute('aria-valuenow')).toBe('754');
  });

  it('gives focus back only once the page is out of inert, and keeps the app around the shell inert too', () => {
    stubSheet(true);

    render(
      <SidePanelProvider param={false}>
        <Capture />
        <header>
          <a href="#main">Skip to content</a>
        </header>
        <div className="shell">
          <main>
            <button type="button">Open report</button>
          </main>
          <SidePanelHost label="Chat panel">
            <button type="button">Close</button>
          </SidePanelHost>
        </div>
      </SidePanelProvider>,
    );

    const opener = screen.getByRole('button', { name: 'Open report' });
    const main = screen.getByRole('main');
    const header = screen.getByRole('banner');
    let inertAtFocus: boolean | undefined;

    opener.focus();
    act(() => void panel.open(file));

    expect(header.hasAttribute('inert')).toBe(true);
    expect(main.hasAttribute('inert')).toBe(true);

    const focus = vi.spyOn(opener, 'focus').mockImplementation(() => {
      inertAtFocus = main.hasAttribute('inert');
    });

    act(() => panel.close());

    expect(focus).toHaveBeenCalled();
    expect(inertAtFocus).toBe(false);
    expect(header.hasAttribute('inert')).toBe(false);
  });

  it('writes a readable panel link, with its colons and slashes as they are', () => {
    stubSheet(false);
    window.history.replaceState(null, '', '/admin/chats/1?tab=a');

    render(
      <SidePanelProvider>
        <Capture />
      </SidePanelProvider>,
    );

    act(() => void panel.open({ id: 'posts/1', kind: 'record', label: 'Launch plan' }));

    expect(window.location.search).toBe('?tab=a&panel=record:posts/1');
    expect(new URL(window.location.href).searchParams.get('panel')).toBe('record:posts/1');

    act(() => void panel.open({ id: 'asset:5', kind: 'file', label: 'a b.ts' }));

    expect(window.location.search).toBe('?tab=a&panel=file:asset:5');

    act(() => panel.close());

    expect(window.location.search).toBe('?tab=a');

    window.history.replaceState(null, '', '/');
  });

  it("leaves the app's dialog and toast containers usable while the sheet is open", () => {
    stubSheet(true);

    render(
      <SidePanelProvider param={false}>
        <Capture />
        <div className="template">
          <main>
            <button type="button">Open report</button>
            <section aria-label="Notifications settings" />
          </main>
          <SidePanelHost label="Chat panel">
            <button type="button">Close</button>
          </SidePanelHost>
        </div>
        <div className="payload__modal-container" data-testid="modals" />
        <div data-testid="toasts">
          <section
            aria-atomic="false"
            aria-label="Notifications alt+T"
            aria-live="polite"
            aria-relevant="additions text"
            tabIndex={-1}
          />
        </div>
      </SidePanelProvider>,
    );

    act(() => void panel.open(file));

    expect(screen.getByRole('main').hasAttribute('inert')).toBe(true);
    expect(screen.getByTestId('modals').hasAttribute('inert')).toBe(false);
    expect(screen.getByTestId('toasts').hasAttribute('inert')).toBe(false);
  });
});
