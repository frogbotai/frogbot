import { hmacMatches, payloadDedupeKey } from 'frogbot/pieces';
import { z } from 'zod';

import { defineWebhookTrigger } from './define.js';

const objectInput = z.object({ objectId: z.string() });
const listInput = z.object({ listId: z.string() });
const webhookData = z.json();
const webhookEvent = z.object({
  id: z.object({
    workspace_id: z.string().optional(),
    meeting_id: z.string().optional(),
    call_recording_id: z.string().optional(),
    record_id: z.string().optional(),
    entry_id: z.string().optional(),
  }),
});

const webhookDelivery = z.object({ events: z.array(webhookEvent).optional() });
const webhookRegistration = z.object({
  data: z.object({ id: z.object({ webhook_id: z.string() }), secret: z.string() }),
});

type ObjectInput = z.output<typeof objectInput>;

type ListInput = z.output<typeof listInput>;

type WebhookEvent = z.output<typeof webhookEvent>;

function trigger<const TSlug extends string, TInput extends z.ZodType>({
  slug,
  eventType,
  input,
  filter,
  resourcePath,
  matches,
}: {
  slug: TSlug;
  eventType: string;
  input: TInput;
  filter?: (input: z.output<TInput>) => { field: string; value: string };
  resourcePath?: (input: z.output<TInput>, event: WebhookEvent) => string;
  matches?: (value: z.output<typeof webhookData>, input: z.output<TInput>) => boolean;
}) {
  return defineWebhookTrigger({
    slug,
    description: `Trigger when an Attio ${eventType} event occurs`,
    type: 'webhook',
    input,
    output: webhookData,
    async onEnable({ client, input, webhookUrl, signal }) {
      const response = await client.request({
        method: 'POST',
        path: '/webhooks',
        body: {
          data: {
            target_url: webhookUrl,
            subscriptions: [
              {
                event_type: eventType,
                filter: filter ? { $and: [{ ...filter(input), operator: 'equals' }] } : null,
              },
            ],
          },
        },
        signal,
      });

      const registration = webhookRegistration.parse(response);

      return {
        webhookId: registration.data.id.webhook_id,
        webhookSecret: registration.data.secret,
      };
    },
    async onDisable({ client, state, signal }) {
      await client.request({
        method: 'DELETE',
        path: `/webhooks/${state.webhookId}`,
        signal,
      });
    },
    async run({ input, client, req, signal, state }) {
      if (!req.text) throw new Error('Attio webhook raw body is unavailable.');

      const body = await req.text();

      const signed = hmacMatches({
        secret: state.webhookSecret,
        body,
        signature: req.headers.get('attio-signature'),
        encoding: 'hex',
      });

      if (!signed) throw new Error('Attio webhook signature is invalid.');

      const event = webhookDelivery.parse(req.data).events?.[0];

      if (!event) return [];

      const value = resourcePath
        ? await client
            .request({ path: resourcePath(input, event), signal })
            .then((result) => z.object({ data: webhookData }).parse(result).data)
        : {
            workspace_id: event.id.workspace_id ?? null,
            meeting_id: event.id.meeting_id ?? null,
            call_recording_id: event.id.call_recording_id ?? null,
          };

      if (matches && !matches(value, input)) return [];

      return [{ dedupeKey: payloadDedupeKey(event), data: value }];
    },
  });
}

const recordEvents = {
  filter: ({ objectId }: ObjectInput) => ({ field: 'id.object_id', value: objectId }),
  resourcePath: ({ objectId }: ObjectInput, event: WebhookEvent) =>
    `/objects/${objectId}/records/${event.id.record_id}`,
};

const listEntryEvents = {
  input: listInput,
  filter: ({ listId }: ListInput) => ({ field: 'id.list_id', value: listId }),
  resourcePath: ({ listId }: ListInput, event: WebhookEvent) =>
    `/lists/${listId}/entries/${event.id.entry_id}`,
};

export const attioTriggers = [
  trigger({
    slug: 'recordCreated',
    eventType: 'record.created',
    input: objectInput,
    ...recordEvents,
  }),
  trigger({
    slug: 'recordUpdated',
    eventType: 'record.updated',
    input: objectInput.extend({
      filterAttribute: z.string().optional(),
      filterValue: z.string().optional(),
    }),
    ...recordEvents,
    matches: (value, input) => {
      if (
        !input.filterAttribute ||
        value === null ||
        typeof value !== 'object' ||
        Array.isArray(value)
      ) {
        return true;
      }

      const recordValues = value.values;

      if (!recordValues || typeof recordValues !== 'object' || Array.isArray(recordValues)) {
        return false;
      }

      const values = recordValues[input.filterAttribute];

      if (!values) return false;
      if (!input.filterValue) return true;

      return JSON.stringify(values).toLowerCase().includes(input.filterValue.toLowerCase());
    },
  }),
  trigger({ slug: 'listEntryCreated', eventType: 'list-entry.created', ...listEntryEvents }),
  trigger({ slug: 'listEntryUpdated', eventType: 'list-entry.updated', ...listEntryEvents }),
  trigger({
    slug: 'callRecordingCreated',
    eventType: 'call-recording.created',
    input: z.object({}),
  }),
];
