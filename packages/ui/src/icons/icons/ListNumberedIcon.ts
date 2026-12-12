import createLucideIcon from '../createLucideIcon.js';
import type { IconNode } from '../types.js';

export const listNumberedIcon: IconNode = [
  [
    'path',
    {
      d: 'M9.1667 5L17.5 5',
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
    },
  ],
  [
    'path',
    {
      d: 'M9.1667 10L17.5 10',
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
    },
  ],
  [
    'path',
    {
      d: 'M9.1667 15L17.5 15',
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
    },
  ],
  [
    'path',
    {
      d: 'M2.5 12.5H3.75C3.9823 12.5 4.0985 12.5 4.1951 12.5192C4.5918 12.5981 4.9019 12.9083 4.9808 13.3049C5 13.4015 5 13.5177 5 13.75C5 13.9823 5 14.0985 4.9808 14.1951C4.9019 14.5917 4.5918 14.9019 4.1951 14.9808C4.0985 15 3.9823 15 3.75 15C3.5177 15 3.4015 15 3.3049 15.0192C2.9082 15.0981 2.5981 15.4083 2.5192 15.8049C2.5 15.9015 2.5 16.0177 2.5 16.25V17C2.5 17.2357 2.5 17.3536 2.5732 17.4267C2.6464 17.5 2.7643 17.5 3 17.5H5',
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
    },
  ],
  [
    'path',
    {
      d: 'M2.5 2.5H3.5C3.6381 2.5 3.75 2.6119 3.75 2.75V7.5M3.75 7.5H2.5M3.75 7.5H5',
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
    },
  ],
];

const ListNumberedIcon = createLucideIcon(
  'ListNumberedIcon',
  listNumberedIcon,
  undefined,
  '0 0 20 20',
);

export default ListNumberedIcon;
