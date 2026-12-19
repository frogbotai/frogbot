import createLucideIcon from '../createLucideIcon.js';
import type { IconNode } from '../types.js';

export const unavailableIcon: IconNode = [
  [
    'path',
    {
      d: 'M22 12C22 6.47715 17.5228 2 12 2C6.47715 2 2 6.47715 2 12C2 17.5228 6.47715 22 12 22C17.5228 22 22 17.5228 22 12Z',
    },
  ],
  [
    'path',
    {
      d: 'M4.92893 4.92893L19.0711 19.0711',
      strokeLinecap: 'round',
    },
  ],
];

const UnavailableIcon = createLucideIcon('Unavailable', unavailableIcon);

export default UnavailableIcon;
