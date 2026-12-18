import createLucideIcon from '../createLucideIcon.js';
import type { IconNode } from '../types.js';

export const calculatorIcon: IconNode = [
  [
    'path',
    {
      d: 'M3.3333 8.3333H16.6667',
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
    },
  ],
  [
    'path',
    {
      d: 'M10 11.5625V11.6667M13.3333 11.5625V11.6667M6.6667 11.5625V11.6667',
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
    },
  ],
  [
    'path',
    {
      d: 'M10 14.8958V15M13.3333 14.8958V15M6.6667 14.8958V15',
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
    },
  ],
  [
    'path',
    {
      d: 'M10.8333 5L13.3333 5',
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
    },
  ],
  [
    'path',
    {
      d: 'M16.6667 7.5V12.5C16.6667 15.2498 16.6667 16.6248 15.8124 17.4791C14.9581 18.3333 13.5832 18.3333 10.8333 18.3333H9.1667C6.4168 18.3333 5.0419 18.3333 4.1876 17.4791C3.3333 16.6248 3.3333 15.2498 3.3333 12.5V7.5C3.3333 4.7501 3.3333 3.3752 4.1876 2.5209C5.0419 1.6667 6.4168 1.6667 9.1667 1.6667H10.8333C13.5832 1.6667 14.9581 1.6667 15.8124 2.5209C16.6667 3.3752 16.6667 4.7501 16.6667 7.5Z',
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
    },
  ],
];

const CalculatorIcon = createLucideIcon('CalculatorIcon', calculatorIcon, undefined, '0 0 20 20');

export default CalculatorIcon;
