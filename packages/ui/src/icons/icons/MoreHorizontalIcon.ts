import createLucideIcon from '../createLucideIcon.js';
import type { IconNode } from '../types.js';

export const moreHorizontalIcon: IconNode = [
  ['path', { d: 'M11.9958 12H12.0048' }],
  ['path', { d: 'M17.9998 12H18.0088' }],
  ['path', { d: 'M5.99976 12H6.00874' }],
];

const MoreHorizontalIcon = createLucideIcon('MoreHorizontalIcon', moreHorizontalIcon);

export default MoreHorizontalIcon;
