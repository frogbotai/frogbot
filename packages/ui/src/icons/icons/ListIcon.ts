import createLucideIcon from '../createLucideIcon.js';
import type { IconNode } from '../types.js';

export const listIcon: IconNode = [
  ['path', { d: 'M2.5 4.1665H2.50833' }],
  ['path', { d: 'M2.5 10H2.50833' }],
  ['path', { d: 'M2.5 15.8335H2.50833' }],
  ['path', { d: 'M6.66669 4.1665H17.5' }],
  ['path', { d: 'M6.66669 10H17.5' }],
  ['path', { d: 'M6.66669 15.8335H17.5' }],
];

const ListIcon = createLucideIcon('ListIcon', listIcon, undefined, '0 0 20 20');

export default ListIcon;
