import { describe, expect, it } from 'vitest';

import { applySnapping } from '../../../packages/plugins/plugin-slides/src/client/canvas-geometry.js';

const rect = { x: 100, y: 200, w: 400, h: 100 };
const targets = {
  vTargets: [
    { value: 960, rank: 3, label: 'center' },
    { value: 128, rank: 2, label: 'margin 128' },
    { value: 0, rank: 1 },
  ],
  hTargets: [
    { value: 540, rank: 3, label: 'center' },
    { value: 952, rank: 2, label: 'margin 128' },
    { value: 1080, rank: 1 },
  ],
};

describe('dragging an element near a guide', () => {
  it.each([
    ['left edge to the margin', [24, 0], [28, 0], [{ orientation: 'v', position: 128 }]],
    ['middle to the center, across', [655, 0], [660, 0], [{ orientation: 'v', position: 960 }]],
    ['middle to the center, down', [0, 295], [0, 290], [{ orientation: 'h', position: 540 }]],
    ['bottom edge to the slide edge', [0, 777], [0, 780], [{ orientation: 'h', position: 1080 }]],
    [
      'both ways at once',
      [655, 295],
      [660, 290],
      [
        { orientation: 'v', position: 960 },
        { orientation: 'h', position: 540 },
      ],
    ],
    ['nothing outside the tolerance', [15, 40], [15, 40], []],
  ])('snaps the %s', (_name, [dx, dy], [toX, toY], guides) => {
    const snapped = applySnapping(rect, dx, dy, targets, 8);

    expect([snapped.dx, snapped.dy]).toEqual([toX, toY]);
    expect(snapped.guides).toMatchObject(guides);
    expect(snapped.guides).toHaveLength(guides.length);
  });

  it('prefers the more important guide to the closer one', () => {
    const crowded = {
      vTargets: [
        { value: 131, rank: 1 },
        { value: 128, rank: 2 },
      ],
      hTargets: [],
    };

    expect(applySnapping(rect, 32, 0, crowded, 8).dx).toBe(28);
  });
});
