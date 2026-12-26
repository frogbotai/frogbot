import { z } from 'zod';

import { definePollingTrigger } from '../define.js';
import { recordSchema } from '../schemas.js';

const dayInMs = 24 * 60 * 60 * 1000;
const overlapInMs = 5 * 60 * 1000;
const createdCursor = z.object({ from: z.number(), seen: z.array(z.string()) });

const newRecordInput = z.object({
  baseId: z.string().min(1).meta({ label: 'Base ID' }),
  tableId: z.string().min(1).meta({ label: 'Table ID' }),
  viewId: z.string().optional().meta({ label: 'View ID' }),
});

export const newRecord = definePollingTrigger({
  slug: 'newRecord',
  description: 'Emit records created since the previous poll.',
  type: 'polling',
  schedule: '*/5 * * * *',
  input: newRecordInput,
  output: recordSchema,
  sample: { id: 'recExample', fields: { Name: 'Example' } },
  async run({ client, input, cursor, signal }) {
    const now = Date.now();
    const previous =
      typeof cursor === 'number'
        ? { from: cursor, seen: [] }
        : createdCursor.safeParse(cursor).data;

    if (!previous) return { events: [], cursor: now };

    const day = new Date(previous.from - dayInMs).toISOString().slice(0, 19).replace('T', ' ');
    const records = await client.listRecords({
      ...input,
      filterByFormula: `IS_AFTER(CREATED_TIME(),DATETIME_PARSE("${day}","YYYY-MM-DD HH:mm:ss"))`,
      signal,
    });

    const createdAfter = (time: number) =>
      records.filter(({ createdTime }) => Date.parse(createdTime ?? '') > time);

    const seen = new Set(previous.seen);
    const from = now - overlapInMs;

    return {
      events: createdAfter(previous.from).filter(({ id }) => !seen.has(id)),
      cursor: { from, seen: createdAfter(from).map(({ id }) => id) },
    };
  },
});

const updatedRecordInput = newRecordInput.extend({
  modifiedTimeField: z.string().min(1).meta({ label: 'Last modified time field name' }),
});

export const newOrUpdatedRecord = definePollingTrigger({
  slug: 'newOrUpdatedRecord',
  description: 'Emit records created or updated since the previous poll.',
  type: 'polling',
  schedule: '*/5 * * * *',
  input: updatedRecordInput,
  output: recordSchema,
  sample: { id: 'recExample', fields: { Name: 'Example' } },
  async run({ client, input, cursor, signal }) {
    const now = Date.now();

    if (typeof cursor !== 'number') return { events: [], cursor: now };

    const since = new Date(cursor).toISOString();
    const records = await client.listRecords({
      ...input,
      filterByFormula: `IS_AFTER({${input.modifiedTimeField}},${JSON.stringify(since)})`,
      signal,
    });

    return { events: records, cursor: now };
  },
});
