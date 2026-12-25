import type { PieceJSON } from 'frogbot/pieces';
import { z } from 'zod';

import { channelMessages, chatMessages } from './actions.js';
import { identifier } from './config.js';
import { defineAppTrigger, definePollingTrigger } from './define.js';
import { channel, chat, message } from './schemas.js';

const cursorSchema = z.object({ since: z.string(), deltaLink: z.string().optional() });

type Cursor = z.output<typeof cursorSchema>;

function readCursor(cursor: PieceJSON | undefined): Cursor | undefined {
  const parsed = cursorSchema.safeParse(cursor);

  return parsed.success ? parsed.data : undefined;
}

function newest(values: { createdDateTime?: string | null }[], fallback: string) {
  return values.reduce((latest, value) => {
    if (!value.createdDateTime) return latest;

    return Date.parse(value.createdDateTime) > Date.parse(latest) ? value.createdDateTime : latest;
  }, fallback);
}

function baseline() {
  return { events: [], cursor: { since: new Date().toISOString() } };
}

function after<T extends { createdDateTime?: string | null }>(values: T[], since: string) {
  return values.filter(
    (value) => value.createdDateTime && Date.parse(value.createdDateTime) > Date.parse(since),
  );
}

function createdTrigger<
  const TSlug extends string,
  TInput extends z.ZodType,
  TCreated extends { createdDateTime?: string | null },
>({
  path,
  output,
  ...trigger
}: {
  slug: TSlug;
  description: string;
  input: TInput;
  output: z.ZodType<TCreated>;
  path: (input: z.output<TInput>) => string;
}) {
  return definePollingTrigger({
    ...trigger,
    type: 'polling',
    schedule: '*/5 * * * *',
    output,
    async run({ client, input, cursor: stored, signal }) {
      const cursor = readCursor(stored);

      if (!cursor) return baseline();

      const values = await client.list(path(input), output, {
        query: { $filter: `createdDateTime gt ${cursor.since}` },
        signal,
      });

      return {
        events: after(values, cursor.since),
        cursor: { since: newest(values, cursor.since) },
      };
    },
  });
}

function messageTrigger<const TSlug extends string, TInput extends z.ZodType>({
  path,
  ...trigger
}: {
  slug: TSlug;
  description: string;
  input: TInput;
  path: (input: z.output<TInput>) => string;
}) {
  return definePollingTrigger({
    ...trigger,
    type: 'polling',
    schedule: '*/5 * * * *',
    output: message,
    async run({ client, input, cursor: stored, signal }) {
      const cursor = readCursor(stored);

      if (!cursor) return baseline();

      let page = await client.page(cursor.deltaLink ?? `${path(input)}/delta`, message, { signal });
      const values = [...page.value];

      while (page.nextLink) {
        page = await client.page(page.nextLink, message, { signal });
        values.push(...page.value);
      }

      const since = newest(values, cursor.since);
      const { deltaLink } = page;
      const nextCursor: PieceJSON = deltaLink ? { since, deltaLink } : { since };

      return { events: after(values, cursor.since), cursor: nextCursor };
    },
  });
}

export const channelCreated = createdTrigger({
  slug: 'channelCreated',
  description: 'Emit channels created in a selected team.',
  input: z.object({ teamId: identifier }),
  output: channel,
  path: ({ teamId }) => `/teams/${encodeURIComponent(teamId)}/channels`,
});

export const channelMessageCreated = messageTrigger({
  slug: 'channelMessageCreated',
  description: 'Emit messages posted in a selected channel.',
  input: z.object({ teamId: identifier, channelId: identifier }),
  path: channelMessages,
});

export const chatCreated = createdTrigger({
  slug: 'chatCreated',
  description: 'Emit chats created for the authenticated user.',
  input: z.object({}),
  output: chat,
  path: () => '/chats',
});

export const chatMessageCreated = messageTrigger({
  slug: 'chatMessageCreated',
  description: 'Emit messages received in a selected chat.',
  input: z.object({ chatId: identifier }),
  path: ({ chatId }) => chatMessages(chatId),
});

const activity = z.record(z.string(), z.unknown());

function activityTrigger<const TSlug extends string>(slug: TSlug, description: string) {
  return defineAppTrigger({
    slug,
    description,
    type: 'app',
    event: slug,
    input: z.object({}),
    output: activity,
    run({ req }) {
      const parsed = activity.parse(req.data);
      const dedupeKey = typeof parsed.id === 'string' ? parsed.id.trim() : '';

      if (!dedupeKey) return Promise.resolve([]);

      return Promise.resolve([{ data: parsed, dedupeKey }]);
    },
  });
}

export const messageReceived = activityTrigger(
  'messageReceived',
  'Emit a Bot Framework message activity received by the bot.',
);
export const messageReactionReceived = activityTrigger(
  'messageReactionReceived',
  'Emit a Bot Framework message reaction activity received by the bot.',
);
export const cardActionReceived = activityTrigger(
  'cardActionReceived',
  'Emit an Adaptive Card action received by the bot.',
);
export const conversationUpdated = activityTrigger(
  'conversationUpdated',
  'Emit a Bot Framework conversation update received by the bot.',
);
export const installationUpdated = activityTrigger(
  'installationUpdated',
  'Emit a Teams app installation update received by the bot.',
);
export const dialogOpened = activityTrigger(
  'dialogOpened',
  'Emit a Teams dialog open activity received by the bot.',
);
export const dialogSubmitted = activityTrigger(
  'dialogSubmitted',
  'Emit a Teams dialog submission received by the bot.',
);

export const microsoftTeamsTriggerDefinitions = [
  channelMessageCreated,
  channelCreated,
  chatCreated,
  chatMessageCreated,
  messageReceived,
  messageReactionReceived,
  cardActionReceived,
  conversationUpdated,
  installationUpdated,
  dialogOpened,
  dialogSubmitted,
];
