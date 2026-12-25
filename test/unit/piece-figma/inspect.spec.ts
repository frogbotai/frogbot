import { describe, expect, it } from 'vitest';

import { inspect, type RawNode } from '../../../packages/pieces/piece-figma/src/nodes.js';

const card: RawNode = {
  id: '2:1',
  name: 'Card',
  type: 'FRAME',
  absoluteBoundingBox: { x: 100, y: 100, width: 320, height: 200 },
  rectangleCornerRadii: [16, 16, 0, 0],
  effects: [
    {
      type: 'DROP_SHADOW',
      visible: true,
      radius: 24,
      spread: -4,
      offset: { x: 0, y: 8 },
      color: { r: 0, g: 0, b: 0, a: 0.25 },
    },
    { type: 'LAYER_BLUR', visible: false, radius: 4 },
    { type: 'BACKGROUND_BLUR', radius: 12 },
  ],
  fills: [
    {
      type: 'GRADIENT_LINEAR',
      gradientStops: [
        { position: 0, color: { r: 0.227, g: 0.812, b: 0.416, a: 1 } },
        { position: 1, color: { r: 0.043, g: 0.071, b: 0.125, a: 0.5 } },
      ],
    },
  ],
  styles: { fill: 'S:brand', effect: 'S:shadow' },
  constraints: { horizontal: 'LEFT_RIGHT', vertical: 'TOP' },
  minWidth: 240,
  maxWidth: 480,
  children: [
    {
      id: '2:2',
      name: 'Title',
      type: 'TEXT',
      absoluteBoundingBox: { x: 116, y: 116, width: 200, height: 24 },
      characters: 'Plan',
      style: { fontFamily: 'Inter', fontSize: 20 },
      styles: { text: 'S:heading', fill: 'S:missing' },
      constraints: { horizontal: 'LEFT', vertical: 'TOP' },
      cornerRadius: 4,
      rectangleCornerRadii: [4, 4, 4, 4],
    },
  ],
};

const styles = {
  'S:brand': 'Brand/Gradient',
  'S:shadow': 'Elevation/2',
  'S:heading': 'Heading L',
};

describe('inspect', () => {
  it('returns shadows, blurs, gradient stops, per-corner radii, style names, constraints and size limits', () => {
    const { node } = inspect({ node: card, depth: 1, styles });

    expect(node).toMatchObject({
      cornerRadii: [16, 16, 0, 0],
      effects: [
        { type: 'DROP_SHADOW', x: 0, y: 8, blur: 24, spread: -4, color: '#000000', opacity: 0.25 },
        { type: 'BACKGROUND_BLUR', blur: 12 },
      ],
      fills: [
        {
          type: 'GRADIENT_LINEAR',
          stops: [
            { position: 0, color: '#3acf6a' },
            { position: 1, color: '#0b1220', opacity: 0.5 },
          ],
        },
      ],
      styles: { fill: 'Brand/Gradient', effect: 'Elevation/2' },
      constraints: { horizontal: 'LEFT_RIGHT', vertical: 'TOP' },
      minWidth: 240,
      maxWidth: 480,
    });
    expect(node.cornerRadius).toBeUndefined();
  });

  it('leaves out defaults: equal corners, left/top constraints and unknown styles', () => {
    const { node } = inspect({ node: card, depth: 1, styles });
    const title = node.children?.[0];

    expect(title?.cornerRadius).toBe(4);
    expect(title?.cornerRadii).toBeUndefined();
    expect(title?.constraints).toBeUndefined();
    expect(title?.styles).toEqual({ text: 'Heading L' });
    expect(title?.effects).toBeUndefined();
  });
});
