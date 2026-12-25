import createLucideIcon from '../createLucideIcon.js';
import type { IconNode } from '../types.js';

export const loadingIcon: IconNode = [
  ['path', { d: 'M12 3V6' }],
  ['path', { d: 'M12 18V21' }],
  ['path', { d: 'M21 12H18' }],
  ['path', { d: 'M6 12H3' }],
  ['path', { d: 'M18.3635 5.63672L16.2422 7.75804' }],
  ['path', { d: 'M7.75804 16.2422L5.63672 18.3635' }],
  ['path', { d: 'M18.3635 18.3635L16.2422 16.2422' }],
  ['path', { d: 'M7.75804 7.75804L5.63672 5.63672' }],
];

const LoadingIcon = createLucideIcon('LoadingIcon', loadingIcon);

export default LoadingIcon;
