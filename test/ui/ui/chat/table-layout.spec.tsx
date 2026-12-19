import { describe, expect, it } from 'vitest';

import { cellSize, markOverflow } from '../../../../packages/ui/src/chat/table-layout';

function edges(scrollWidth: number, clientWidth: number, scrollLeft: number) {
  const element = document.createElement('div');

  Object.defineProperties(element, {
    scrollWidth: { value: scrollWidth },
    clientWidth: { value: clientWidth },
  });

  element.scrollLeft = scrollLeft;
  markOverflow(element);

  return [element.hasAttribute('data-more-start'), element.hasAttribute('data-more-end')];
}

describe('cellSize', () => {
  it('calls up to 14 characters short and 40 or more long', () => {
    expect(cellSize('Jan 14')).toBe('short');
    expect(cellSize('  Not started  ')).toBe('short');
    expect(cellSize('Final copy from legal')).toBeUndefined();
    expect(cellSize('x'.repeat(40))).toBe('long');
    expect(cellSize('   ')).toBeUndefined();
  });
});

describe('markOverflow', () => {
  it('flags only the edges with hidden columns', () => {
    expect(edges(400, 400, 0)).toEqual([false, false]);
    expect(edges(800, 400, 0)).toEqual([false, true]);
    expect(edges(800, 400, 200)).toEqual([true, true]);
    expect(edges(800, 400, 400)).toEqual([true, false]);
  });
});
