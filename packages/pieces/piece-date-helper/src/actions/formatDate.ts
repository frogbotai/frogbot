import { quoted } from 'frogbot/pieces';
import { z } from 'zod';

import { correctedFormat, formatSchema, parseDate, timeZoneSchema } from '../date.js';
import { defineAction } from '../define.js';

const input = z.object({
  inputDate: z.string().meta({ label: 'Input Date' }),
  inputFormat: formatSchema.meta({ label: 'From Time Format' }),
  inputTimeZone: timeZoneSchema.meta({ label: 'From Time Zone' }),
  outputFormat: formatSchema.meta({ label: 'To Time Format' }),
  outputTimeZone: timeZoneSchema.meta({ label: 'To Time Zone' }),
});

export const formatDate = defineAction({
  slug: 'formatDate',
  label: 'Format date',
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.inputDate,
          (inputDate) => `formatted ${inputDate}`,
          'formatted a date',
        )
      : `formatted ${calls.length} dates`,
  description: 'Convert a date from one format and time zone to another.',
  input,
  output: z.object({ result: z.string() }),
  idempotent: true,
  run({ input: value }) {
    const parsed = parseDate(value.inputDate, value.inputFormat);
    const result = parsed
      .tz(value.inputTimeZone, true)
      .tz(value.outputTimeZone)
      .format(correctedFormat(value.outputFormat));

    return Promise.resolve({ result });
  },
});
