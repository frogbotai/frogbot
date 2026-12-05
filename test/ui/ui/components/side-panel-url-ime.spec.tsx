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

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('leaves an Esc that cancels an IME composition to the IME', () => {
    renderHost();

    act(() => void panel.open({ id: '12', kind: 'asset', label: 'report.pdf' }));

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

  it('hands Next a state without its own keys, so its router takes the new ?panel=', () => {
    const original = window.history.replaceState.bind(window.history);
    const applied: string[] = [];

    original({ __NA: true, __PRIVATE_NEXTJS_INTERNALS_TREE: 'tree', scroll: 4 }, '');

    vi.spyOn(window.history, 'replaceState').mockImplementation((data, unused, url) => {
      const state = data as Record<string, unknown> | null;

      if (!state?.__NA && url) applied.push(String(url));

      original(
        state?.__NA ? state : { ...state, __NA: true, __PRIVATE_NEXTJS_INTERNALS_TREE: 'tree' },
        unused,
        url,
      );
    });

    renderHost();
    act(() => void panel.open({ id: '12', kind: 'asset', label: 'report.pdf' }));

    expect(applied).toEqual(['/admin/chats/1?panel=asset:12']);
    expect(window.history.state).toEqual({
      __NA: true,
      __PRIVATE_NEXTJS_INTERNALS_TREE: 'tree',
      scroll: 4,
    });
  });
});
