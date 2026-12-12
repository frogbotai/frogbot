import createLucideIcon from '../createLucideIcon.js';
import type { IconNode } from '../types.js';

export const brandSalesforceIcon: IconNode = [
  [
    'path',
    {
      d: 'M9.989 5.405c.773-.806 1.85-1.305 3.041-1.306 1.583 0 2.964 .883 3.699 2.193a5.109 5.109 0 0 1 2.09-.444c2.855 0 5.169 2.334 5.169 5.214 0 2.88-2.314 5.214-5.169 5.214a5.128 5.128 0 0 1-1.018-.102c-.648 1.155-1.882 1.935-3.298 1.936a3.759 3.759 0 0 1-1.653-.38c-.656 1.544-2.186 2.627-3.968 2.626-1.856 0-3.438-1.175-4.046-2.822-.265 .056-.54 .086-.822 .086-2.21 0-4.002-1.81-4.002-4.043a4.05 4.05 0 0 1 2.001-3.503 4.631 4.631 0 0 1-.383-1.849C1.63 5.656 3.715 3.575 6.287 3.575c1.51 0 2.852 .718 3.702 1.83',
      fill: 'currentColor',
    },
  ],
];

const BrandSalesforceIcon = createLucideIcon(
  'BrandSalesforceIcon',
  brandSalesforceIcon,
  0,
  '0 0 24 24',
);

export default BrandSalesforceIcon;
