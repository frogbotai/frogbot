import createLucideIcon from '../createLucideIcon.js';
import type { IconNode } from '../types.js';

export const brandAsanaIcon: IconNode = [
  [
    'path',
    {
      d: 'M18.78 12.653c-2.882 0-5.22 2.336-5.22 5.22s2.338 5.22 5.22 5.22 5.22-2.34 5.22-5.22-2.336-5.22-5.22-5.22zm-13.56 0c-2.88 0-5.22 2.337-5.22 5.22s2.338 5.22 5.22 5.22 5.22-2.338 5.22-5.22-2.336-5.22-5.22-5.22zm12-6.525c0 2.883-2.337 5.22-5.22 5.22-2.882 0-5.22-2.337-5.22-5.22 0-2.88 2.338-5.22 5.22-5.22 2.883 0 5.22 2.34 5.22 5.22z',
      fill: 'currentColor',
    },
  ],
];

const BrandAsanaIcon = createLucideIcon('BrandAsanaIcon', brandAsanaIcon, 0, '0 0 24 24');

export default BrandAsanaIcon;
