import { randomBytes } from 'node:crypto';

import { z } from 'zod';

import { GitlabError } from './client.js';
import { defineWebhookTrigger } from './define.js';
import { project, projectPath } from './fields.js';
import { deliveryId, sameSecret } from './webhook.js';

const event = z.looseObject({
  object_kind: z.string(),
  event_type: z.string().optional(),
  user: z.looseObject({ id: z.number().int().optional(), username: z.string() }).optional(),
  project: z.looseObject({ id: z.number().int(), path_with_namespace: z.string() }).optional(),
  object_attributes: z.looseObject({}).optional(),
});

type GitlabEvent = z.output<typeof event>;

type HookEvents = 'merge_requests_events' | 'note_events' | 'pipeline_events';

function trigger<
  const TSlug extends string,
  TInput extends z.ZodObject<{ project: typeof project }>,
>({
  slug,
  description,
  events,
  kind,
  input,
  match,
}: {
  slug: TSlug;
  description: string;
  events: HookEvents;
  kind: string;
  input: TInput;
  match(delivery: GitlabEvent, input: z.output<TInput>): boolean;
}) {
  return defineWebhookTrigger({
    slug,
    description,
    type: 'webhook',
    input,
    output: event,
    async onEnable({ client, input: values, signal, webhookUrl }) {
      const secret = randomBytes(32).toString('hex');
      const hook = await client.request(
        `${projectPath(values.project)}/hooks`,
        z.looseObject({ id: z.number().int() }),
        {
          method: 'POST',
          body: {
            url: webhookUrl,
            token: secret,
            push_events: false,
            merge_requests_events: events === 'merge_requests_events',
            note_events: events === 'note_events',
            pipeline_events: events === 'pipeline_events',
            enable_ssl_verification: true,
          },
          signal,
        },
      );

      return { hookId: hook.id, project: values.project, secret };
    },
    async onDisable({ client, signal, state }) {
      await client
        .request(`${projectPath(state.project)}/hooks/${state.hookId}`, z.unknown(), {
          method: 'DELETE',
          signal,
        })
        .catch((error: unknown) => {
          if (!(error instanceof GitlabError && error.status === 404)) throw error;
        });
    },
    async run({ input: values, req, state }) {
      if (!sameSecret(req.headers.get('x-gitlab-token'), state.secret)) {
        throw new Error('GitLab webhook token is invalid.');
      }

      const delivery = event.safeParse(req.data);

      if (!delivery.success || delivery.data.object_kind !== kind) return [];
      if (!match(delivery.data, values)) return [];

      const body = req.arrayBuffer
        ? Buffer.from(await req.arrayBuffer()).toString('utf8')
        : JSON.stringify(req.data);

      return [{ data: delivery.data, dedupeKey: deliveryId(req.headers, body) }];
    },
  });
}

function attribute(delivery: GitlabEvent, key: string): unknown {
  return delivery.object_attributes?.[key];
}

const mergeRequestActions = [
  'open',
  'close',
  'reopen',
  'update',
  'approval',
  'approved',
  'unapproval',
  'unapproved',
  'merge',
] as const;

export const mergeRequestActivity = trigger({
  slug: 'mergeRequestActivity',
  description:
    'Emit merge request events: opened, updated, approved, merged, closed or reopened. Filter with actions.',
  events: 'merge_requests_events',
  kind: 'merge_request',
  input: z.object({
    project,
    actions: z.array(z.enum(mergeRequestActions)).optional(),
  }),
  match: (delivery, input) =>
    !input.actions?.length ||
    input.actions.some((action) => action === attribute(delivery, 'action')),
});

export const commentCreated = trigger({
  slug: 'commentCreated',
  description: 'Emit new comments on merge requests and issues.',
  events: 'note_events',
  kind: 'note',
  input: z.object({ project }),
  match: (delivery) =>
    ['MergeRequest', 'Issue'].includes(String(attribute(delivery, 'noteable_type'))) &&
    (attribute(delivery, 'action') ?? 'create') === 'create',
});

const finished = ['success', 'failed', 'canceled', 'skipped'];

export const pipelineFinished = trigger({
  slug: 'pipelineFinished',
  description: 'Emit pipelines that finished: succeeded, failed, canceled or skipped.',
  events: 'pipeline_events',
  kind: 'pipeline',
  input: z.object({ project, ref: z.string().optional() }),
  match: (delivery, input) =>
    finished.includes(String(attribute(delivery, 'status'))) &&
    (!input.ref || attribute(delivery, 'ref') === input.ref),
});
