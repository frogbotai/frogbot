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
});
