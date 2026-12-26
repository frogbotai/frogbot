import { z } from 'zod';

import { definePollingTrigger } from './define.js';
import { listAll } from './pagination.js';

const output = z.looseObject({ sid: z.string(), date_created: z.string() });
const dayInMs = 24 * 60 * 60 * 1000;
const emptyInput = z.object({});
const cursorSchema = z.object({ date: z.number(), sid: z.string() });

type Cursor = z.output<typeof cursorSchema>;

type Resource = z.output<typeof output>;

const cursorOf = (item: Resource): Cursor => ({
  date: Date.parse(item.date_created),
  sid: item.sid,
});

const compare = (left: Cursor, right: Cursor) =>
  left.date - right.date || left.sid.localeCompare(right.sid);

const completed = (item: Resource) => item.status === 'completed';

function pollingTrigger<const TSlug extends string, TInput extends z.ZodType>({
  slug,
  description,
  input,
  resource,
  key,
  query,
  dayFilter,
  keep = () => true,
}: {
  slug: TSlug;
  description: string;
  input: TInput;
  resource: string;
  key: string;
  query?: (input: z.output<TInput>) => Record<string, unknown>;
  dayFilter?: 'DateCreated>' | 'StartTime>';
  keep?: (item: Resource) => boolean;
}) {
  return definePollingTrigger({
    slug,
    description,
    type: 'polling',
    schedule: '*/5 * * * *',
    input,
    output,
    async run({ client, input, cursor, signal }) {
      const previous = cursorSchema.safeParse(cursor).data;
      const items = await listAll<Resource>(client, {
        resource,
        key,
        query: {
          ...query?.(input),
          ...(dayFilter && previous?.date
            ? { [dayFilter]: new Date(previous.date - dayInMs).toISOString().slice(0, 10) }
            : {}),
        },
        signal,
      });

      const sorted = items
        .filter(keep)
        .sort((left, right) => compare(cursorOf(left), cursorOf(right)));

      const newest = sorted.at(-1);

      return {
        events: previous ? sorted.filter((item) => compare(cursorOf(item), previous) > 0) : [],
        cursor: newest ? cursorOf(newest) : (previous ?? { date: 0, sid: '' }),
      };
    },
  });
}

export const incomingSms = pollingTrigger({
  slug: 'incomingSms',
  description: 'Emit newly received inbound SMS messages',
  input: z.object({ phoneNumber: z.string().min(1) }),
  resource: 'Messages',
  key: 'messages',
  query: ({ phoneNumber }) => ({ To: phoneNumber }),
  keep: (item) => item.direction === 'inbound',
});

export const phoneNumberAdded = pollingTrigger({
  slug: 'phoneNumberAdded',
  description: 'Emit newly added incoming phone numbers',
  input: emptyInput,
  resource: 'IncomingPhoneNumbers',
  key: 'incoming_phone_numbers',
});

export const recordingCompleted = pollingTrigger({
  slug: 'recordingCompleted',
  description: 'Emit newly completed call recordings',
  input: emptyInput,
  resource: 'Recordings',
  key: 'recordings',
  dayFilter: 'DateCreated>',
});

export const transcriptionCompleted = pollingTrigger({
  slug: 'transcriptionCompleted',
  description: 'Emit newly completed recording transcriptions',
  input: emptyInput,
  resource: 'Transcriptions',
  key: 'transcriptions',
  keep: completed,
});

export const callCompleted = pollingTrigger({
  slug: 'callCompleted',
  description: 'Emit newly completed incoming and outgoing calls',
  input: emptyInput,
  resource: 'Calls',
  key: 'calls',
  dayFilter: 'StartTime>',
  keep: completed,
});
