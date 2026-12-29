import { times } from 'frogbot/pieces';
import { z } from 'zod';

import { clockInput, correctedFormat, dayjs, parseTime } from '../date.js';
import { defineAction } from '../define.js';

const input = z.object(clockInput);

function previousMonthBoundary(value: z.output<typeof input>, boundary: 'startOf' | 'endOf') {
  const now = dayjs().tz(value.timeZone);
  const selectedTime = value.currentTime ? now.format('HH:mm') : value.time;
  const { hours, minutes } = parseTime(selectedTime);
  const month = now.subtract(1, 'month').format('YYYY-MM');
  const date = dayjs.utc(`${month}-01`)[boundary]('month').format('YYYY-MM-DD');
  const result = dayjs.tz(`${date} ${hours}:${minutes}:00`, value.timeZone);

  return Promise.resolve({ result: result.format(correctedFormat(value.timeFormat)) });
}

export const firstDayOfPreviousMonth = defineAction({
  slug: 'firstDayOfPreviousMonth',
  label: 'First day of previous month',
  summary: times('got the first day of last month'),
  description: 'Get the first day of the previous month.',
  input,
  output: z.object({ result: z.string() }),
  idempotent: false,
  async run({ input: value }) {
    return previousMonthBoundary(value, 'startOf');
  },
});

export const lastDayOfPreviousMonth = defineAction({
  slug: 'lastDayOfPreviousMonth',
  label: 'Last day of previous month',
  summary: times('got the last day of last month'),
  description: 'Get the last day of the previous month.',
  input,
  output: z.object({ result: z.string() }),
  idempotent: false,
  async run({ input: value }) {
    return previousMonthBoundary(value, 'endOf');
  },
});
