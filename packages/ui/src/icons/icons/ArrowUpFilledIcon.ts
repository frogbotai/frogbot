import createLucideIcon from '../createLucideIcon.js';
import type { IconNode } from '../types.js';

export const arrowUpFilledIcon: IconNode = [
  [
    'path',
    {
      d: 'M8 14C8 14 10.9459 10 12 10C13.0541 10 16 14 16 14',
      fill: 'currentColor',
    },
  ],
  [
    'path',
    {
      d: 'M8 14C8 14 10.9459 10 12 10C13.0541 10 16 14 16 14L8 14Z',
      fill: 'currentColor',
    },
  ],
];

const ArrowUpFilledIcon = createLucideIcon('ArrowUpFilledIcon', arrowUpFilledIcon, 2);

export default ArrowUpFilledIcon;
