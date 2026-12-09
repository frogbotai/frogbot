import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { useTrayDrag } from '../../../packages/ui/src/admin/views/unscheduled/useTrayDrag.js';

function pointer(target: Element | Window, type: string, x: number, y: number) {
  const event = new MouseEvent(type, { bubbles: true, button: 0, clientX: x, clientY: y });

  Object.defineProperty(event, 'pointerType', { value: 'mouse' });
  fireEvent(target, event);
}

function Rows({ onDrop, onOpen }: { onDrop: () => void; onOpen: (id: string) => void }) {
  const drag = useTrayDrag({ onDrop });

  return (
    <>
      {['a', 'b'].map((id) => (
        <button
          key={id}
          onClick={() => {
            if (drag.clicked()) return;
            onOpen(id);
          }}
          onPointerDown={(event) => drag.press(id, id, event)}
          type="button"
        >
          {id}
        </button>
      ))}
    </>
  );
}

describe('tray drag click swallowing', () => {
  it('after a drop away from the row, the next click on a row still opens it', () => {
    const onDrop = vi.fn();
    const onOpen = vi.fn();

    render(<Rows onDrop={onDrop} onOpen={onOpen} />);

    pointer(screen.getByRole('button', { name: 'a' }), 'pointerdown', 10, 10);
    pointer(window, 'pointermove', 400, 200);
    pointer(window, 'pointerup', 400, 200);

    expect(onDrop).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'b' }));

    expect(onOpen).toHaveBeenCalledWith('b');
  });
});
