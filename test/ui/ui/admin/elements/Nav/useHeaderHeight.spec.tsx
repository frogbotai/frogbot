import { act, render, screen } from '@testing-library/react';
import { useLayoutEffect, useRef } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { useHeaderHeight } from '../../../../../../packages/ui/src/admin/elements/Nav/useHeaderHeight';

let height = 56;
const observers = new Map<ResizeObserver, () => void>();

const heightOn = (id: string) =>
  screen.getByTestId(id).style.getPropertyValue('--app-header-height');

const resize = (next = height) =>
  act(() => {
    height = next;
    observers.forEach((notify) => notify());
  });

beforeEach(() => {
  height = 56;
  observers.clear();

  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(notify: () => void) {
        observers.set(this as never, notify);
      }

      observe() {}
      disconnect() {
        observers.delete(this as never);
      }
    },
  );

  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(() => height);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function Nav() {
  const ref = useRef<HTMLDivElement>(null);
  useHeaderHeight(ref);

  return <div ref={ref} />;
}

const first: Record<string, string> = {};

function Content({ id }: { id: string }) {
  useLayoutEffect(() => {
    first[id] = heightOn(id);
  }, [id]);

  return null;
}

const page = (id: string, header = true) => (
  <div className="template-default" data-testid={id} key={id}>
    <Nav />
    {header ? <header className="app-header" /> : null}
    <Content id={id} />
  </div>
);

it('carries the measured header height to the next page before its content measures itself', () => {
  const view = render(page('one'));

  resize();

  expect(heightOn('one')).toBe('56px');

  view.rerender(page('two'));

  expect(first.two).toBe('56px');

  const write = vi.spyOn(CSSStyleDeclaration.prototype, 'setProperty');

  resize();

  expect(write).not.toHaveBeenCalled();
});

it('follows a header that changes height, and leaves a page without a header alone', () => {
  const view = render(page('three'));

  resize(96);

  expect(heightOn('three')).toBe('96px');

  view.rerender(page('four', false));

  expect(heightOn('four')).toBe('');
});
