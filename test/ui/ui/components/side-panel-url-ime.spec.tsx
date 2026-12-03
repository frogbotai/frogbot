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

function renderHost() {
  return render(
    <SidePanelProvider>
      <Capture />
      <input aria-label="Composer" />
      <SidePanelHost label="Chat panel">
        <p>Shown</p>
      </SidePanelHost>
    </SidePanelProvider>,
  );
}

describe('side panel host: IME and URL', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({ addEventListener: vi.fn(), matches: false, removeEventListener: vi.fn() })),
    );

    window.history.replaceState(null, '', '/admin/chats/1');
  });

  afterEach(() => vi.unstubAllGlobals());

  it('leaves an Esc that cancels an IME composition to the IME', () => {
    renderHost();

    act(() => void panel.open({ id: '12', kind: 'file', label: 'report.pdf' }));

    fireEvent.keyDown(screen.getByLabelText('Composer'), { key: 'Escape', isComposing: true });

    expect(screen.queryByRole('complementary', { name: 'Chat panel' })).not.toBeNull();
  });

  it.each(['posts/a:b:c', 'posts/100%', 'posts/a&panel=file:9#x', 'posts/a+b c', 'posts/日本'])(
    'reopens a record with the id %s from the URL it wrote',
    (id) => {
      const first = renderHost();

      act(() => void panel.open({ id, kind: 'record', label: 'Odd' }));
      first.unmount();

      renderHost();

      expect(panel.entry).toMatchObject({ id, kind: 'record' });
    },
  );
});
