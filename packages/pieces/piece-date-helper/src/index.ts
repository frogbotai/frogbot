import { definePiece } from 'frogbot/pieces';

import { addSubtractDate } from './actions/addSubtractDate.js';
import { dateDifference } from './actions/dateDifference.js';
import { extractDateParts } from './actions/extractDateParts.js';
import { formatDate } from './actions/formatDate.js';
import { getCurrentDate } from './actions/getCurrentDate.js';
import { nextDayOfWeek } from './actions/nextDayOfWeek.js';
import { nextDayOfYear } from './actions/nextDayOfYear.js';
import { firstDayOfPreviousMonth, lastDayOfPreviousMonth } from './actions/previousMonth.js';

export const createDateHelper = definePiece({
  slug: 'date-helper',
  label: 'Date Helper',
  icon: 'calendar',
  admin: {
    description: 'Manipulate, format, and extract dates and times',
    group: 'Core',
  },
  actions: [
    getCurrentDate,
    formatDate,
    extractDateParts,
    dateDifference,
    addSubtractDate,
    nextDayOfWeek,
    nextDayOfYear,
    firstDayOfPreviousMonth,
    lastDayOfPreviousMonth,
  ],
});
