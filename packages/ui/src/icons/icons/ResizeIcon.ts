import createLucideIcon from '../createLucideIcon.js';
import type { IconNode } from '../types.js';

export const resizeIcon: IconNode = [
  ['path', { d: 'M10 20V4' }],
  ['path', { d: 'M14 20V4' }],
  ['path', { d: 'M10 12H4' }],
  ['path', { d: 'M20 12H14' }],
  ['path', { d: 'M18 9C18.6068 9.58984 21 11.1597 21 12C21 12.8403 18.6068 14.4102 18 15' }],
  ['path', { d: 'M6 9C5.3932 9.58984 3 11.1597 3 12C3 12.8403 5.3932 14.4102 6 15' }],
];

const ResizeIcon = createLucideIcon('ResizeIcon', resizeIcon);

export default ResizeIcon;
