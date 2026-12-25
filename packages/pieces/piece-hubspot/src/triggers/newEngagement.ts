import { z } from 'zod';

import { definePollingTrigger } from '../define.js';
import { crmRecord } from '../records.js';
import {
  baseline,
  emit,
  epochOf,
  type PollItem,
  readCursor,
  schedule,
  searchSince,
} from './poll.js';

const shared = ['hs_timestamp', 'hubspot_owner_id', 'hs_createdate', 'hs_lastmodifieddate'];

const activities = {
  NOTE: { objectType: 'notes', properties: ['hs_note_body'] },
  EMAIL: {
    objectType: 'emails',
    properties: ['hs_email_subject', 'hs_email_text', 'hs_email_direction', 'hs_email_status'],
  },
  CALL: {
    objectType: 'calls',
    properties: [
      'hs_call_title',
      'hs_call_body',
      'hs_call_direction',
      'hs_call_duration',
      'hs_call_status',
    ],
  },
  MEETING: {
    objectType: 'meetings',
    properties: [
      'hs_meeting_title',
      'hs_meeting_body',
      'hs_meeting_start_time',
      'hs_meeting_end_time',
      'hs_meeting_outcome',
    ],
  },
  TASK: {
    objectType: 'tasks',
    properties: ['hs_task_subject', 'hs_task_body', 'hs_task_status', 'hs_task_priority'],
  },
} as const;

type ActivityType = keyof typeof activities;

const activityTypes = Object.keys(activities) as ActivityType[];

const output = z.object({ type: z.enum(activityTypes), record: crmRecord });

export const newEngagement = definePollingTrigger({
  slug: 'newEngagement',
  description:
    'Emit each new activity (note, email, call, meeting or task), optionally of one type, from the v3 activity objects.',
  type: 'polling',
  schedule,
  input: z.object({
    eventType: z
      .enum(activityTypes)
      .optional()
      .meta({ label: 'Activity type', description: 'Every type when empty.' }),
  }),
  output,
  async run({ client, input, cursor, signal }) {
    const previous = readCursor(cursor);

    if (!previous) return baseline(Date.now());

    const items: PollItem<z.output<typeof output>>[] = [];
    let reached = Infinity;

    for (const type of input.eventType ? [input.eventType] : activityTypes) {
      const { objectType, properties } = activities[type];
      const search = await searchSince(client, {
        previous,
        objectType,
        timeProperty: 'hs_createdate',
        properties: [...shared, ...properties],
        signal,
      });

      items.push(
        ...search.records.map((record) => ({
          id: `${objectType}:${record.id}`,
          epoch: epochOf(record, 'hs_createdate'),
          event: { type, record },
        })),
      );

      reached = Math.min(reached, search.reached);
    }

    return emit(previous, items, reached);
  },
});
