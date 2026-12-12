import createLucideIcon from '../createLucideIcon.js';
import type { IconNode } from '../types.js';

export const brandZoomIcon: IconNode = [
  [
    'path',
    {
      d: 'M24 12c0 1.272-.096 2.544-.312 3.768-.648 4.056-3.864 7.272-7.92 7.92C14.544 23.904 13.272 24 12 24s-2.544-.096-3.768-.312c-4.056-.648-7.272-3.864-7.92-7.92C.096 14.544 0 13.272 0 12s.096-2.544 .312-3.768c.648-4.056 3.864-7.272 7.92-7.92C9.456 .096 10.728 0 12 0s2.544 .096 3.768 .312c4.056 .648 7.272 3.864 7.92 7.92C23.904 9.456 24 10.728 24 12M19.128 19.488H7.032c-.792 0-1.56-.432-1.92-1.128-.432-.816-.264-1.8 .384-2.448l8.424-8.424H7.872c-1.656 0-3-1.344-3-3h11.136c.792 0 1.56 .432 1.92 1.128 .432 .816 .264 1.8-.384 2.448l-8.4 8.448h6.984c1.656 0 3 1.32 3 2.976',
      fill: 'currentColor',
      fillRule: 'evenodd',
    },
  ],
];

const BrandZoomIcon = createLucideIcon('BrandZoomIcon', brandZoomIcon, 0, '0 0 24 24');

export default BrandZoomIcon;
