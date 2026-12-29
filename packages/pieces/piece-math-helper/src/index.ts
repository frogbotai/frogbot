import { definePiece } from 'frogbot/pieces';

import {
  addNumbers,
  divideNumbers,
  generateRandomNumber,
  getRemainder,
  multiplyNumbers,
  subtractNumbers,
} from './actions.js';

export const createMathHelper = definePiece({
  slug: 'mathHelper',
  label: 'Math Helper',
  icon: 'calculator',
  admin: { description: 'Perform mathematical operations', group: 'Core' },
  actions: [
    addNumbers,
    subtractNumbers,
    multiplyNumbers,
    divideNumbers,
    getRemainder,
    generateRandomNumber,
  ],
});
