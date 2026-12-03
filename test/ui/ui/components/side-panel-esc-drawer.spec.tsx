import { act, fireEvent, render, screen } from '@testing-library/react';
import { type ReactNode, useEffect, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  type SidePanelContextValue,
  SidePanelHost,
  SidePanelProvider,
  useSidePanel,
  useSidePanelLayer,
} from '../../../../packages/ui/src/index';

let panel: SidePanelContextValue;

function Capture() {
  panel = useSidePanel()!;

  return null;
}

function ModalLayer({ children }: { children: (open: boolean) => ReactNode }) {
  const [open, setOpen] = useState(true);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };

    document.addEventListener('keydown', onKeyDown);

    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  return children(open);
}

function Drawer({ open }: { open: boolean }) {
  useSidePanelLayer(open);

  return open ? <input aria-label="Drawer field" /> : null;
}

describe('Esc with a drawer open inside the side panel', () => {
  beforeEach(() => {
    vi.useFakeTimers();

    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({ addEventListener: vi.fn(), matches: false, removeEventListener: vi.fn() })),
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('closes only the drawer, then the panel on the next Esc', () => {
    render(
      <ModalLayer>
        {(open) => (
          <SidePanelProvider param={false}>
            <Capture />
            <SidePanelHost label="Chat panel">
              <p>Record form</p>
              <Drawer open={open} />
            </SidePanelHost>
          </SidePanelProvider>
        )}
      </ModalLayer>,
    );

    act(() => void panel.open({ id: 'posts/3', kind: 'record', label: 'Launch plan' }));

    fireEvent.keyDown(screen.getByLabelText('Drawer field'), { key: 'Escape' });

    act(() => {
      vi.runAllTimers();
    });

    expect(screen.queryByLabelText('Drawer field')).toBeNull();
    expect(screen.getByText('Record form')).toBeTruthy();

    fireEvent.keyDown(document.body, { key: 'Escape' });

    expect(screen.queryByText('Record form')).toBeNull();
  });
});
