import { fireEvent, render, within } from '@testing-library/react';
import { useRef, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import {
  type ResizeHandleEdge,
  useResizeHandle,
} from '../../../../packages/ui/src/components/side-panel-resize';

if (!('PointerEvent' in window)) {
  Object.defineProperty(window, 'PointerEvent', { value: MouseEvent });
}

function Panel({
  dir,
  edge,
  onCommit,
}: {
  dir?: 'rtl';
  edge?: ResizeHandleEdge;
  onCommit: (width: number) => void;
}) {
  const ref = useRef<HTMLElement>(null);
  const [width, setWidth] = useState(300);

  const resize = useResizeHandle({
    clamp: (next) => Math.round(Math.min(400, Math.max(200, next))),
    edge,
    onCommit,
    onResize: setWidth,
    panelRef: ref,
    width,
  });

  return (
    <aside data-width={width} ref={ref} style={dir ? { direction: dir } : undefined}>
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- the window splitter widget */}
      <div aria-label="Resize" aria-valuenow={width} role="separator" tabIndex={0} {...resize} />
    </aside>
  );
}

function setup(props: { dir?: 'rtl'; edge?: ResizeHandleEdge } = {}) {
  const onCommit = vi.fn();

  const { container } = render(<Panel {...props} onCommit={onCommit} />);
  const aside = container.querySelector('aside')!;

  aside.getBoundingClientRect = () => ({ left: 100, right: 400 }) as DOMRect;

  return { aside, handle: within(container).getByRole('separator'), onCommit };
}

function drag(handle: HTMLElement, clientX: number) {
  fireEvent.pointerDown(handle, { button: 0, pointerId: 1 });
  fireEvent.pointerMove(handle, { clientX, pointerId: 1 });
  fireEvent.pointerUp(handle, { pointerId: 1 });
}

describe('useResizeHandle', () => {
  it('keeps the left edge as before: dragging left and ArrowLeft widen the panel', () => {
    const { aside, handle, onCommit } = setup();

    drag(handle, 50);

    expect(aside.dataset.width).toBe('350');
    expect(onCommit).toHaveBeenLastCalledWith(350);

    fireEvent.keyDown(handle, { key: 'ArrowLeft' });

    expect(aside.dataset.width).toBe('366');

    fireEvent.keyDown(handle, { key: 'ArrowRight', shiftKey: true });

    expect(aside.dataset.width).toBe('318');
    expect(onCommit).toHaveBeenLastCalledWith(318);
  });

  it('resizes from the right edge: dragging right and ArrowRight widen the panel', () => {
    const { aside, handle, onCommit } = setup({ edge: 'right' });

    drag(handle, 450);

    expect(aside.dataset.width).toBe('350');
    expect(onCommit).toHaveBeenLastCalledWith(350);

    fireEvent.keyDown(handle, { key: 'ArrowRight' });

    expect(aside.dataset.width).toBe('366');

    fireEvent.keyDown(handle, { key: 'ArrowLeft', shiftKey: true });

    expect(aside.dataset.width).toBe('318');

    drag(handle, 900);

    expect(aside.dataset.width).toBe('400');
  });

  it('puts the inline-end edge on the right, and on the left in a right-to-left page', () => {
    const ltr = setup({ edge: 'inline-end' });

    fireEvent.keyDown(ltr.handle, { key: 'ArrowRight' });

    expect(ltr.aside.dataset.width).toBe('316');

    const rtl = setup({ dir: 'rtl', edge: 'inline-end' });

    fireEvent.keyDown(rtl.handle, { key: 'ArrowLeft' });

    expect(rtl.aside.dataset.width).toBe('316');

    drag(rtl.handle, 0);

    expect(rtl.aside.dataset.width).toBe('400');
  });

  it('commits nothing for a click, or a key at a bound', () => {
    const { handle, onCommit } = setup({ edge: 'right' });

    fireEvent.pointerDown(handle, { button: 0, pointerId: 1 });
    fireEvent.pointerUp(handle, { pointerId: 1 });
    fireEvent.keyDown(handle, { key: 'ArrowLeft', shiftKey: true });
    fireEvent.keyDown(handle, { key: 'ArrowLeft', shiftKey: true });
    fireEvent.keyDown(handle, { key: 'ArrowLeft', shiftKey: true });

    expect(onCommit).toHaveBeenCalledTimes(3);
    expect(onCommit).toHaveBeenLastCalledWith(200);

    fireEvent.keyDown(handle, { key: 'ArrowLeft' });

    expect(onCommit).toHaveBeenCalledTimes(3);
  });
});
