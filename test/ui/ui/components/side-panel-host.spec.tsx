import { readFileSync } from 'node:fs';

import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  type SidePanelContextValue,
  type SidePanelGuard,
  SidePanelHost,
  SidePanelProvider,
  useSidePanel,
} from '../../../../packages/ui/src/index';

let panel: SidePanelContextValue;

if (!('PointerEvent' in window)) {
  Object.defineProperty(window, 'PointerEvent', { value: MouseEvent });
}

function Capture() {
  panel = useSidePanel()!;

  return null;
}

function Menu() {
  return (
    <div role="menu">
      <button type="button">Item</button>
    </div>
  );
}

function renderHost({ menu = false }: { menu?: boolean } = {}) {
  return render(
    <SidePanelProvider>
      <Capture />
      <SidePanelHost label="Chat panel">
        <p>Shown</p>
        {menu ? <Menu /> : null}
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

const file = { id: '12', kind: 'asset', label: 'report.pdf' };
const record = { id: 'posts/3', kind: 'record', label: 'Launch plan' };

describe('SidePanelHost', () => {
  beforeEach(() => {
    stubSheet(false);
    window.localStorage.clear();
    window.history.replaceState(null, '', '/admin/chats');
  });

  afterEach(() => vi.unstubAllGlobals());

  it('opens an entry, holds it in ?panel=, and closes', () => {
    renderHost();

    expect(screen.queryByRole('complementary', { name: 'Chat panel' })).toBeNull();

    act(() => void panel.open(file));

    expect(screen.getByRole('complementary', { name: 'Chat panel' }).textContent).toContain(
      'Shown',
    );
    expect(window.location.search).toBe('?panel=asset:12');

    act(() => panel.close());

    expect(screen.queryByRole('complementary')).toBeNull();
    expect(window.location.search).toBe('');
  });

  it('reopens the entry in the URL on load', () => {
    window.history.replaceState(null, '', '/admin/chats/1?panel=record%3Aposts%2F3');

    renderHost();

    expect(panel.entry).toEqual({ id: 'posts/3', kind: 'record', label: 'posts/3' });
    expect(screen.getByRole('complementary', { name: 'Chat panel' })).toBeTruthy();
  });

  it('keeps entries held only in memory out of the URL', () => {
    renderHost();

    act(
      () =>
        void panel.open({ data: { text: 'hi' }, id: 'local:1', kind: 'asset', label: 'Pasted' }),
    );

    expect(window.location.search).toBe('');
  });

  it('resizes from its edge with the keyboard and keeps the width', () => {
    const { unmount } = renderHost();

    act(() => void panel.open(file));

    const handle = screen.getByRole('separator', { name: 'Resize panel' });

    expect(handle.getAttribute('aria-valuenow')).toBe('480');

    fireEvent.keyDown(handle, { key: 'ArrowLeft' });
    fireEvent.keyDown(handle, { key: 'ArrowLeft', shiftKey: true });

    expect(handle.getAttribute('aria-valuenow')).toBe('544');
    expect(window.localStorage.getItem('fb-side-panel-width')).toBe('544');

    unmount();
    renderHost();
    act(() => void panel.open(file));

    expect(
      screen.getByRole('separator', { name: 'Resize panel' }).getAttribute('aria-valuenow'),
    ).toBe('544');
  });

  it('resizes by dragging its edge, within bounds', () => {
    renderHost();
    act(() => void panel.open(file));

    const handle = screen.getByRole('separator', { name: 'Resize panel' });
    const aside = screen.getByRole('complementary');

    aside.getBoundingClientRect = () => ({ right: 1200 }) as DOMRect;

    fireEvent.pointerDown(handle, { button: 0, pointerId: 1 });
    fireEvent.pointerMove(handle, { clientX: 600, pointerId: 1 });
    fireEvent.pointerUp(handle, { pointerId: 1 });

    expect(aside.style.getPropertyValue('--fb-side-panel-width')).toBe('600px');

    fireEvent.pointerDown(handle, { button: 0, pointerId: 1 });
    fireEvent.pointerMove(handle, { clientX: 1100, pointerId: 1 });
    fireEvent.pointerUp(handle, { pointerId: 1 });

    expect(aside.style.getPropertyValue('--fb-side-panel-width')).toBe('320px');
    expect(window.localStorage.getItem('fb-side-panel-width')).toBe('320');
  });

  it('covers the page as a sheet below 64rem, without a resize handle', () => {
    stubSheet(true);
    renderHost();
    act(() => void panel.open(file));

    const aside = screen.getByRole('complementary', { name: 'Chat panel' });

    expect(aside.className).toContain('fb-side-panel-host--sheet');
    expect(screen.queryByRole('separator', { name: 'Resize panel' })).toBeNull();
  });

  it('expands over the page', () => {
    renderHost();
    act(() => void panel.open(file));
    act(() => panel.setExpanded(true));

    expect(screen.getByRole('complementary').className).toContain('fb-side-panel-host--expanded');

    act(() => panel.close());
    act(() => void panel.open(file));

    expect(screen.getByRole('complementary').className).not.toContain('--expanded');
  });

  it('layers the expanded panel above the chat composer and hides the chat under it', () => {
    const zIndex = (css: string, selector: string) => {
      const start = css.indexOf(`${selector} {`);
      const body = css.slice(start, css.indexOf('}', start));

      expect(start).toBeGreaterThan(-1);

      return Number(body.match(/z-index: (\d+);/)?.[1]);
    };

    const host = readFileSync('packages/ui/src/components/side-panel-host.css', 'utf8');
    const composer = readFileSync('packages/ui/src/chat/composer/composer.css', 'utf8');
    const menu = readFileSync('packages/ui/src/chat/composer/menu.css', 'utf8');
    const expanded = zIndex(host, '.fb-side-panel-host--expanded');

    expect(expanded).toBeGreaterThan(zIndex(composer, '.fb-composer__gradient'));
    expect(expanded).toBeGreaterThan(zIndex(menu, '.fb-composer-menu'));
    expect(host).toMatch(
      /\.fb-chat-shell:has\(> \.fb-side-panel-host--expanded\) > \.fb-chat-shell__main \{\s*visibility: hidden;/,
    );
  });

  it('closes on Esc, but leaves it to an open menu inside first', () => {
    renderHost({ menu: true });
    act(() => void panel.open(file));

    fireEvent.keyDown(screen.getByRole('button', { name: 'Item' }), { key: 'Escape' });

    expect(panel.entry).toBe(file);

    fireEvent.keyDown(document.body, { key: 'Escape' });

    expect(panel.entry).toBeUndefined();
  });

  it("doesn't let an agent suggestion take an open panel", async () => {
    renderHost();

    await act(async () => expect(await panel.open(file, { agent: true })).toBe('shown'));
    await act(async () => expect(await panel.open(record, { agent: true })).toBe('held'));

    expect(panel.entry).toBe(file);
  });

  it('switches an open panel to an entry asked for, with the shown one as the back link', async () => {
    renderHost();
    act(() => void panel.open(file));

    await act(async () => expect(await panel.open(record, { from: 'agent' })).toBe('shown'));

    expect(panel.entry).toBe(record);
    expect(panel.parent).toEqual(file);
    expect(panel.opened.map((entry) => entry.id)).toEqual([record.id, file.id]);

    act(() => panel.back());

    expect(panel.entry).toEqual(file);
  });

  it('asks the guard not to ask on a switch, and resolves held when it holds', async () => {
    renderHost();
    act(() => void panel.open(file));

    const guard = vi.fn<SidePanelGuard>((_proceed, options) => options?.held?.());

    act(() => panel.setGuard(guard));

    await act(async () => expect(await panel.open(record, { from: 'agent' })).toBe('held'));

    expect(guard).toHaveBeenCalledWith(expect.any(Function), {
      ask: false,
      held: expect.any(Function),
    });
    expect(panel.entry).toBe(file);
    expect(panel.parent).toBeUndefined();

    act(() => void panel.open(record));

    expect(guard).toHaveBeenLastCalledWith(expect.any(Function), { held: expect.any(Function) });
  });

  it('keeps the whole back stack when two switches land in one tick', async () => {
    renderHost();
    act(() => void panel.open(file));

    const other = { id: 'posts/4', kind: 'record', label: 'Roadmap' };

    await act(async () => {
      const { open } = panel;

      await Promise.all([open(record, { from: 'agent' }), open(other, { from: 'agent' })]);
    });

    expect(panel.entry).toBe(other);

    act(() => panel.back());

    expect(panel.entry).toEqual(record);
    expect(panel.parent).toEqual(file);
  });

  it('keeps each switch on the back stack when two wait on an autosaving guard', async () => {
    renderHost();
    act(() => void panel.open(file));

    act(() =>
      panel.setGuard((proceed, options) => {
        void Promise.resolve(true).then((saved) => (saved ? proceed() : options?.held?.()));
      }),
    );

    const other = { id: 'posts/4', kind: 'record', label: 'Roadmap' };

    let results: string[] = [];

    await act(async () => {
      const { open } = panel;

      results = await Promise.all([
        open(record, { from: 'agent' }),
        open(other, { from: 'agent' }),
      ]);
    });

    expect(results).toEqual(['shown', 'shown']);
    expect(panel.entry).toBe(other);
    expect(panel.parent).toEqual(record);
  });

  it("treats an agent suggestion as one even with from: 'agent'", async () => {
    renderHost();
    act(() => void panel.open(file));

    await act(async () =>
      expect(await panel.open(record, { agent: true, from: 'agent' })).toBe('held'),
    );

    expect(panel.entry).toBe(file);
  });

  it('resolves held when the guard holds an ordinary open, as when the person stays', async () => {
    renderHost();
    act(() => void panel.open(file));
    act(() => panel.setGuard((_proceed, options) => options?.held?.()));

    await act(async () => expect(await panel.open(record)).toBe('held'));

    expect(panel.entry).toBe(file);
  });

  it('resolves shown and keeps the view when asked for the entry shown now', async () => {
    renderHost();
    act(() => void panel.open({ ...record, view: 'preview' }));

    await act(async () =>
      expect(await panel.open({ ...record, label: 'Renamed' }, { from: 'agent' })).toBe('shown'),
    );

    expect(panel.entry).toEqual({ ...record, label: 'Renamed', view: 'preview' });
    expect(panel.parent).toBeUndefined();
  });

  it("keeps an entry's view on the entry shown only, out of the back stack and the opened list", () => {
    renderHost();
    act(() => void panel.open({ ...record, view: 'preview' }, { agent: true }));

    expect(panel.entry).toEqual({ ...record, view: 'preview' });

    act(() => void panel.open({ ...record, label: 'Renamed' }));

    expect(panel.entry?.view).toBe('preview');

    act(() => void panel.open(file, { from: 'panel' }));

    expect(panel.parent?.view).toBeUndefined();
    expect(panel.opened.every((entry) => entry.view === undefined)).toBe(true);
  });

  it('goes back to the entry it was drilled into from, and lists everything opened', () => {
    renderHost();
    act(() => void panel.open(file));
    act(() => void panel.open(record, { from: 'panel' }));

    expect(panel.parent).toBe(file);
    expect(panel.opened.map(({ label }) => label)).toEqual(['Launch plan', 'report.pdf']);

    act(() => panel.back());

    expect(panel.entry).toBe(file);
    expect(panel.parent).toBeUndefined();

    act(() => void panel.open(record));

    expect(panel.parent).toBeUndefined();
  });

  it('lets the content hold off a close or switch', () => {
    renderHost();
    act(() => void panel.open(file));

    let pending: (() => void) | undefined;

    act(() => panel.setGuard((proceed) => (pending = proceed)));
    act(() => panel.close());

    expect(panel.entry).toBe(file);

    act(() => pending?.());

    expect(panel.entry).toBeUndefined();
  });
});
