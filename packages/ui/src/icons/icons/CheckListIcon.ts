import createLucideIcon from '../createLucideIcon.js';
import type { IconNode } from '../types.js';

export const checkListIcon: IconNode = [
  ['path', { d: 'M11 6H21' }],
  ['path', { d: 'M11 12H21' }],
  ['path', { d: 'M11 18H21' }],
  ['path', { d: 'M3 7.39286C3 7.39286 4 8.04466 4.5 9C4.5 9 6 5.25 8 4' }],
  ['path', { d: 'M3 18.3929C3 18.3929 4 19.0447 4.5 20C4.5 20 6 16.25 8 15' }],
];

const CheckListIcon = createLucideIcon('CheckListIcon', checkListIcon);

export default CheckListIcon;
