import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { NavAdapterProvider } from '../../../../packages/ui/src/nav/adapter';
import { NavShell } from '../../../../packages/ui/src/nav/NavShell';
import { maxNavWidth, readNavWidth } from '../../../../packages/ui/src/nav/navWidth';

let isMobile = false;

vi.mock('../../../../packages/ui/src/hooks/use-mobile.js', () => ({
  useIsMobile: () => isMobile,
}));

if (!('PointerEvent' in window)) {
  Object.defineProperty(window, 'PointerEvent', { value: MouseEvent });
}

const shell = () => document.querySelector('.fb-nav-shell') as HTMLElement;
const handle = () => screen.getByRole('separator', { name: 'Resize navigation' });
const openWidth = () => shell().style.getPropertyValue('--frogbot-nav-open-width');

function setViewport(width: number) {
  act(() => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: width });
    window.dispatchEvent(new Event('resize'));
  });
}

function renderShell({
  children,
  initialOpen,
  initialWidth,
}: { children?: React.ReactNode; initialOpen?: boolean; initialWidth?: number } = {}) {
  const set = vi.fn();

  const view = render(
    <NavAdapterProvider preferences={{ get: () => Promise.resolve(undefined), set }}>
      <NavShell homePath="/" initialOpen={initialOpen} initialWidth={initialWidth}>
        {children}
      </NavShell>
    </NavAdapterProvider>,
  );

  return { set, view };
}

describe('NavShell resizing', () => {
  const innerWidth = window.innerWidth;

  beforeEach(() => {
    isMobile = false;
    setViewport(1600);
  });

  afterEach(() => setViewport(innerWidth));

  it('bounds the width to 240–400px and keeps 920px for the page while the window allows', () => {
    expect(maxNavWidth(1600)).toBe(400);
    expect(maxNavWidth(1250)).toBe(330);
    expect(maxNavWidth(1000)).toBe(240);
    expect(readNavWidth(120)).toBe(240);
    expect(readNavWidth(999)).toBe(400);
    expect(readNavWidth(null)).toBeUndefined();
    expect(readNavWidth('300')).toBeUndefined();
  });

  it('opens at 272px as a keyboard-operable window splitter on its inline-end edge', () => {
    const { set } = renderShell();

    expect(openWidth()).toBe('272px');
    expect(handle().getAttribute('aria-valuenow')).toBe('272');
    expect(handle().getAttribute('aria-valuemin')).toBe('240');
    expect(handle().getAttribute('aria-valuemax')).toBe('400');
    expect(handle().tabIndex).toBe(0);

    fireEvent.keyDown(handle(), { key: 'ArrowRight' });
    fireEvent.keyDown(handle(), { key: 'ArrowRight', shiftKey: true });

    expect(openWidth()).toBe('336px');
    expect(set).toHaveBeenLastCalledWith('nav', { open: true, width: 336 });

    fireEvent.keyDown(handle(), { key: 'ArrowLeft' });

    expect(openWidth()).toBe('320px');
  });

  it('resizes by dragging its right edge, within bounds, and saves the width with the open state', () => {
    const { set } = renderShell();

    shell().getBoundingClientRect = () => ({ left: 0, right: 272 }) as DOMRect;

    fireEvent.pointerDown(handle(), { button: 0, pointerId: 1 });
    fireEvent.pointerMove(handle(), { clientX: 1000, pointerId: 1 });
    fireEvent.pointerUp(handle(), { pointerId: 1 });

    expect(openWidth()).toBe('400px');
    expect(set).toHaveBeenLastCalledWith('nav', { open: true, width: 400 });

    fireEvent.pointerDown(handle(), { button: 0, pointerId: 1 });
    fireEvent.pointerMove(handle(), { clientX: 100, pointerId: 1 });
    fireEvent.pointerUp(handle(), { pointerId: 1 });

    expect(openWidth()).toBe('240px');
    expect(set).toHaveBeenCalledTimes(2);
  });

  it('starts at the saved width and keeps it through a collapse and reopen', () => {
    const { set } = renderShell({ initialWidth: 360 });

    expect(openWidth()).toBe('360px');

    fireEvent.click(screen.getByRole('button', { name: 'Close sidebar' }));

    expect(set).toHaveBeenLastCalledWith('nav', { open: false, width: 360 });
    expect(screen.queryByRole('separator', { name: 'Resize navigation' })).toBeNull();
    expect(openWidth()).toBe('');

    fireEvent.click(screen.getByRole('button', { name: 'Open sidebar' }));

    expect(openWidth()).toBe('360px');
    expect(set).toHaveBeenLastCalledWith('nav', { open: true, width: 360 });
  });

  it('narrows to fit a smaller window without collapsing or saving, and widens back', () => {
    const { set } = renderShell({ initialWidth: 400 });

    setViewport(1250);

    expect(shell().dataset.navState).toBe('desktop-nav-open');
    expect(openWidth()).toBe('330px');
    expect(handle().getAttribute('aria-valuemax')).toBe('330');

    setViewport(900);

    expect(shell().dataset.navState).toBe('desktop-nav-open');
    expect(openWidth()).toBe('240px');

    fireEvent.keyDown(handle(), { key: 'ArrowRight' });

    expect(openWidth()).toBe('240px');
    expect(set).not.toHaveBeenCalled();

    setViewport(1600);

    expect(openWidth()).toBe('400px');
  });

  it('resets to 272px on double-click and clears the saved width', () => {
    const { set } = renderShell({ initialWidth: 380 });

    fireEvent.doubleClick(handle());

    expect(openWidth()).toBe('272px');
    expect(set).toHaveBeenLastCalledWith('nav', { open: true, width: null });
  });

  it('writes the width to its parent for the host layout, only while open on desktop', () => {
    const { view } = renderShell({ initialWidth: 300 });
    const parent = view.container;

    expect(parent.style.getPropertyValue('--frogbot-nav-open-width')).toBe('300px');

    fireEvent.click(screen.getByRole('button', { name: 'Close sidebar' }));

    expect(parent.style.getPropertyValue('--frogbot-nav-open-width')).toBe('');
  });

  it('leaves the width on a page being replaced until it is gone, so the old page is not restyled', () => {
    const width = (element: Element | null) =>
      (element as HTMLElement).style.getPropertyValue('--frogbot-nav-open-width');

    const page = (id: string, shell = true) => (
      <NavAdapterProvider
        preferences={{ get: () => Promise.resolve(undefined), set: () => undefined }}
      >
        <div data-testid={id} key={id}>
          {shell ? <NavShell homePath="/" initialWidth={300} key="shell" /> : null}
        </div>
      </NavAdapterProvider>
    );

    const view = render(page('first'));
    const removed: string[] = [];

    const original = Node.prototype.removeChild;

    const removeChild = vi.spyOn(Node.prototype, 'removeChild').mockImplementation(function (
      this: Node,
      child: Node,
    ) {
      if (child instanceof HTMLElement && child.dataset.testid) removed.push(width(child));

      return original.call(this, child);
    });

    view.rerender(page('second'));
    removeChild.mockRestore();

    expect(removed).toEqual(['300px']);
    expect(width(screen.getByTestId('second'))).toBe('300px');

    view.rerender(page('second', false));

    expect(width(screen.getByTestId('second'))).toBe('');
  });

  it('keeps the width on its parent when another shell takes its place', () => {
    const page = (id: string) => (
      <NavAdapterProvider
        preferences={{ get: () => Promise.resolve(undefined), set: () => undefined }}
      >
        <NavShell homePath="/" initialWidth={300} key={id} />
      </NavAdapterProvider>
    );

    const view = render(page('first'));
    view.rerender(page('second'));

    expect(view.container.style.getPropertyValue('--frogbot-nav-open-width')).toBe('300px');
  });

  it('resizes the Settings sidebar too, saving the saved open state rather than the forced one', () => {
    const { set } = renderShell({
      children: <nav aria-label="Settings">Settings items</nav>,
      initialOpen: false,
    });

    fireEvent.keyDown(handle(), { key: 'ArrowRight' });

    expect(set).toHaveBeenLastCalledWith('nav', { open: false, width: 288 });
  });

  it('has no resize handle or width in the phone drawer', () => {
    isMobile = true;
    renderShell({ initialWidth: 360 });

    fireEvent.click(screen.getByRole('button', { name: 'Open navigation' }));

    expect(shell().dataset.navState).toBe('mobile-nav-open');
    expect(screen.queryByRole('separator')).toBeNull();
    expect(openWidth()).toBe('');
  });

  describe('while the edge is dragged', () => {
    const press = () => {
      shell().getBoundingClientRect = () => ({ left: 0, right: 272 }) as DOMRect;
      fireEvent.pointerDown(handle(), { button: 0, pointerId: 1 });
      fireEvent.gotPointerCapture(handle(), { pointerId: 1 });
    };

    const move = (clientX: number) =>
      fireEvent.pointerMove(handle(), { buttons: 1, clientX, pointerId: 1 });

    const release = (type: 'pointerCancel' | 'pointerUp' = 'pointerUp') => {
      const edge = handle();

      fireEvent[type](edge, { pointerId: 1 });
      fireEvent.lostPointerCapture(edge, { pointerId: 1 });
    };

    const pageWidth = (parent: HTMLElement) =>
      parent.style.getPropertyValue('--frogbot-nav-open-width');

    it.each(['pointerUp', 'pointerCancel'] as const)(
      'writes the width on the sidebar for each move and on the page once, at %s',
      (type) => {
        const { set, view } = renderShell();
        const parent = view.container;

        press();

        const write = vi.spyOn(parent.style, 'setProperty');

        for (const clientX of [280, 300, 340]) {
          move(clientX);

          expect(openWidth()).toBe(`${clientX}px`);
          expect(handle().getAttribute('aria-valuenow')).toBe(`${clientX}`);
          expect(pageWidth(parent)).toBe('272px');
        }

        expect(write).not.toHaveBeenCalled();

        release(type);

        expect(write).toHaveBeenCalledTimes(1);
        expect(parent.getAttribute('style')).toBe('--frogbot-nav-open-width: 340px;');
        expect(set.mock.calls).toEqual([['nav', { open: true, width: 340 }]]);
      },
    );

    it('gives the page the width when the pointer is lost with no release', () => {
      const { view } = renderShell();

      press();
      move(340);
      fireEvent.lostPointerCapture(handle(), { pointerId: 1 });

      expect(pageWidth(view.container)).toBe('340px');

      move(360);

      expect(pageWidth(view.container)).toBe('360px');
    });

    it('keeps no width from a drag cut short by a collapse, for the next time it opens', () => {
      const { view } = renderShell();

      press();
      move(340);
      fireEvent.click(screen.getByRole('button', { name: 'Close sidebar' }));

      expect(pageWidth(view.container)).toBe('');

      fireEvent.click(screen.getByRole('button', { name: 'Open sidebar' }));

      expect(openWidth()).toBe('340px');
      expect(pageWidth(view.container)).toBe('340px');
    });

    it('gives the page the bounded width after the window shrinks during a drag', () => {
      const { view } = renderShell();

      press();
      move(390);
      setViewport(1250);

      expect(openWidth()).toBe('330px');

      release();

      expect(pageWidth(view.container)).toBe('330px');
    });

    it('clears the width from the page when it unmounts during a drag', () => {
      const { view } = renderShell();
      const parent = view.container;

      press();
      move(340);
      view.unmount();

      expect(pageWidth(parent)).toBe('');
    });
  });
});
