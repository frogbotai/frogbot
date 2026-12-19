import createLucideIcon from '../createLucideIcon.js';
import type { IconNode } from '../types.js';

/** Six dots in two columns: the handle that drags a row to another place. */
export const gripVerticalIcon: IconNode = [
  [
    'path',
    {
      d: 'M6.66669 4.1665H6.67502',
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
    },
  ],
  [
    'path',
    {
      d: 'M13.3333 4.1665H13.3417',
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
    },
  ],
  [
    'path',
    {
      d: 'M6.66669 10H6.67502',
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
    },
  ],
  [
    'path',
    {
      d: 'M13.3333 10H13.3417',
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
    },
  ],
  [
    'path',
    {
      d: 'M6.66669 15.8335H6.67502',
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
    },
  ],
  [
    'path',
    {
      d: 'M13.3333 15.8335H13.3417',
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
    },
  ],
];

const GripVerticalIcon = createLucideIcon(
  'GripVerticalIcon',
  gripVerticalIcon,
  undefined,
  '0 0 20 20',
);

export default GripVerticalIcon;
