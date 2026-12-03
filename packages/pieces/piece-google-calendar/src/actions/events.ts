import { randomUUID } from 'node:crypto';

import { quoted } from 'frogbot/pieces';
import type { calendar_v3 } from 'googleapis';
import { z } from 'zod';

import { requestOptions } from '../client.js';
import {
  calendarId,
  dateTime,
  eventFields,
  eventOutput,
  eventReference,
  sendUpdates,
  validRange,
} from '../config.js';
import { defineAction } from '../define.js';
import { calendars, colors } from './options.js';

function eventBody(input: z.output<typeof eventFields>): calendar_v3.Schema$Event {
  const body: calendar_v3.Schema$Event = {};
  if (input.title !== undefined) body.summary = input.title;
  if (input.startDateTime !== undefined) body.start = { dateTime: input.startDateTime };
  if (input.endDateTime !== undefined) body.end = { dateTime: input.endDateTime };
  if (input.attendees !== undefined) body.attendees = input.attendees.map((email) => ({ email }));

  for (const field of ['location', 'description', 'colorId'] as const) {
    if (input[field] !== undefined) body[field] = input[field];
  }

  for (const field of [
    'guestsCanModify',
    'guestsCanInviteOthers',
    'guestsCanSeeOtherGuests',
  ] as const) {
    if (input[field] !== undefined) body[field] = input[field];
  }

  if (input.createMeetLink) {
    body.conferenceData = {
      createRequest: { requestId: randomUUID(), conferenceSolutionKey: { type: 'hangoutsMeet' } },
    };
  }

  return body;
}

const createInput = eventFields
  .extend({
    calendarId,
    title: z.string().min(1),
    startDateTime: dateTime,
    sendUpdates: sendUpdates.default('all'),
    guestsCanModify: z.boolean().default(false),
    guestsCanInviteOthers: z.boolean().default(false),
    guestsCanSeeOtherGuests: z.boolean().default(false),
  })
  .refine((input) => validRange({ start: input.startDateTime, end: input.endDateTime }), {
    message: 'End date must be after start date.',
    path: ['endDateTime'],
  });

export const createEvent = defineAction({
  slug: 'createEvent',
  label: { en: 'Create event' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.title,
          (title) => `created Google Calendar event ${title}`,
          'created a Google Calendar event',
        )
      : `created ${calls.length} Google Calendar events`,
  description:
    'Create an event with attendees, guest permissions, notifications, and an optional Google Meet conference. Duration defaults to 30 minutes.',
  input: createInput,
  output: eventOutput,
  idempotent: false,
  options: { calendarId: calendars('writer'), colorId: colors },
  async run({ client, input, req }) {
    const body = eventBody(input);

    body.end ??= {
      dateTime: new Date(Date.parse(input.startDateTime) + 30 * 60_000).toISOString(),
    };

    return (
      await client.events.insert(
        {
          calendarId: input.calendarId,
          sendUpdates: input.sendUpdates,
          conferenceDataVersion: input.createMeetLink ? 1 : 0,
          requestBody: body,
        },
        requestOptions(req),
      )
    ).data as z.output<typeof eventOutput>;
  },
});

const updateInput = eventReference
  .extend(eventFields.shape)
  .refine((input) => validRange({ start: input.startDateTime, end: input.endDateTime }), {
    message: 'End date must be after start date.',
    path: ['endDateTime'],
  });

export const updateEvent = defineAction({
  slug: 'updateEvent',
  label: { en: 'Update event' },
  summary: ({ calls }) => {
    if (calls.length > 1) return `updated ${calls.length} Google Calendar events`;

    const { title } = calls[0].input;

    return quoted(
      title,
      (name) => `updated Google Calendar event ${name}`,
      'updated a Google Calendar event',
    );
  },
  description:
    'Update only supplied event fields, preserving omitted fields. An empty attendees array clears guests.',
  input: updateInput,
  output: eventOutput,
  idempotent: false,
  options: { calendarId: calendars('writer'), colorId: colors },
  async run({ client, input, req }) {
    const reference = { calendarId: input.calendarId, eventId: input.eventId };
    const { data: existing } = await client.events.get(reference, requestOptions(req));
    const body = eventBody(input);
    if (body.start) body.start = { date: null, timeZone: existing.start?.timeZone, ...body.start };
    if (body.end) body.end = { date: null, timeZone: existing.end?.timeZone, ...body.end };
    if (
      !validRange({
        start: body.start?.dateTime ?? existing.start?.dateTime,
        end: body.end?.dateTime ?? existing.end?.dateTime,
      })
    ) {
      throw new Error('End date must be after start date.');
    }

    return (
      await client.events.patch(
        {
          ...reference,
          sendUpdates: input.sendUpdates,
          conferenceDataVersion: input.createMeetLink ? 1 : undefined,
          requestBody: body,
        },
        {
          ...requestOptions(req),
          headers: existing.etag ? { 'If-Match': existing.etag } : undefined,
        },
      )
    ).data as z.output<typeof eventOutput>;
  },
});

const attendeesInput = eventReference.extend({
  attendees: z.array(z.email()).min(1),
  sendUpdates: sendUpdates.optional(),
});

export const addAttendees = defineAction({
  slug: 'addAttendees',
  label: { en: 'Add attendees' },
  summary: ({ calls }) => {
    if (calls.length > 1) return `added attendees to ${calls.length} Google Calendar events`;

    const { attendees } = calls[0].input;

    return attendees.length === 1
      ? quoted(
          attendees[0],
          (email) => `added ${email} to a Google Calendar event`,
          'added an attendee to a Google Calendar event',
        )
      : `added ${attendees.length} attendees to a Google Calendar event`;
  },
  description:
    'Append attendees to an event while retaining existing attendees and their RSVP details.',
  input: attendeesInput,
  output: eventOutput,
  idempotent: false,
  options: { calendarId: calendars('writer') },
  async run({ client, input, req }) {
    const reference = { calendarId: input.calendarId, eventId: input.eventId };
    const { data: existing } = await client.events.get(reference, requestOptions(req));

    return (
      await client.events.patch(
        {
          ...reference,
          sendUpdates: input.sendUpdates,
          requestBody: {
            attendees: [
              ...(existing.attendees ?? []),
              ...input.attendees.map((email) => ({ email })),
            ],
          },
        },
        {
          ...requestOptions(req),
          headers: existing.etag ? { 'If-Match': existing.etag } : undefined,
        },
      )
    ).data as z.output<typeof eventOutput>;
  },
});

const quickInput = z.object({
  calendarId,
  text: z.string().trim().min(1),
  sendUpdates: sendUpdates.default('none'),
});

export const createQuickEvent = defineAction({
  slug: 'createQuickEvent',
  label: { en: 'Quick add event' },
  summary: ({ calls }) =>
    calls.length === 1
      ? 'quick-added a Google Calendar event'
      : `quick-added ${calls.length} Google Calendar events`,
  description:
    'Create an event from a natural-language description using Google Calendar quick add.',
  input: quickInput,
  output: eventOutput,
  idempotent: false,
  options: { calendarId: calendars('writer') },
  async run({ client, input, req }) {
    const { data } = await client.events.quickAdd(input, requestOptions(req));

    return data as z.output<typeof eventOutput>;
  },
});

const deleteInput = eventReference.extend({ sendUpdates: sendUpdates.optional() });
export const deleteEvent = defineAction({
  slug: 'deleteEvent',
  label: { en: 'Delete event' },
  summary: ({ calls }) =>
    calls.length === 1
      ? 'deleted a Google Calendar event'
      : `deleted ${calls.length} Google Calendar events`,
  description: 'Delete an event, optionally notifying guests.',
  input: deleteInput,
  output: z.object({ deleted: z.literal(true) }),
  idempotent: true,
  options: { calendarId: calendars('writer') },
  async run({ client, input, req }) {
    await client.events.delete(input, requestOptions(req));

    return { deleted: true as const };
  },
});
