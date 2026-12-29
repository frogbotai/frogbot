import type { FrogBotRequest } from 'frogbot';
import { payloadDedupeKey } from 'frogbot/pieces';
import { z } from 'zod';

import { type SlackClient, slackValue } from './client.js';
import { defineAppTrigger } from './define.js';
import { eventMap, slackEvent, slackWorkspace } from './webhook.js';

const emptyInput = z.object({});
const messageFilters = {
  ignoreBots: z.boolean().default(false),
};

const selfFilters = {
  ...messageFilters,
  ignoreSelfMessages: z.boolean().default(false),
};

const channel = z.string().min(1).meta({ label: 'Channel ID' });
const user = z.string().min(1).meta({ label: 'User ID' });
const eventOutput = slackValue;

async function event(args: { client: SlackClient; req: FrogBotRequest }) {
  const deliveredWorkspace = slackWorkspace(args.req);

  if (!deliveredWorkspace || deliveredWorkspace !== (await args.client.workspaceId())) {
    return undefined;
  }

  return slackEvent(args.req);
}

function emit(value: Record<string, unknown> | undefined) {
  return value ? [{ dedupeKey: payloadDedupeKey(value), data: value }] : [];
}

async function selfUser(client: SlackClient) {
  const response = await client.request('auth.test');

  return typeof response.user_id === 'string' ? response.user_id : undefined;
}

async function channelMessage({
  client,
  req,
  input: { ignoreBots, channels = [] },
}: {
  client: SlackClient;
  req: FrogBotRequest;
  input: { ignoreBots: boolean; channels?: string[] };
}) {
  const value = await event({ client, req });

  if (!value || !['channel', 'group'].includes(String(value.channel_type))) return undefined;
  if (channels.length && !channels.includes(String(value.channel))) return undefined;
  if (ignoreBots && value.bot_id) return undefined;

  return value;
}

async function directMessage({
  client,
  req,
  input: { ignoreBots, ignoreSelfMessages },
}: {
  client: SlackClient;
  req: FrogBotRequest;
  input: { ignoreBots: boolean; ignoreSelfMessages: boolean };
}) {
  const value = await event({ client, req });

  if (!value || value.channel_type !== 'im') return undefined;
  if (ignoreBots && value.bot_id) return undefined;
  if (ignoreSelfMessages && value.user === (await selfUser(client))) return undefined;

  return value;
}

function command(text: unknown, userId: string, commands: string[]) {
  if (typeof text !== 'string') return undefined;

  const match = text.match(new RegExp(`<@${userId}>\\s+(.+)`, 's'));

  if (!match) return undefined;

  const parts = match[1].trim().split(/\s+/);
  const name = parts[0].toLowerCase();

  return commands.includes(name) ? { command: name, args: parts.slice(1) } : undefined;
}

const anyMessageInput = z.object(messageFilters);

export const messageCreated = defineAppTrigger({
  slug: 'messageCreated',
  description: 'Trigger for a message in any public or private channel.',
  type: 'app',
  event: 'message',
  input: anyMessageInput,
  output: eventOutput,
  async run(args) {
    return emit(await channelMessage(args));
  },
});

const channelMessageInput = anyMessageInput.extend({ channel });

export const channelMessageCreated = defineAppTrigger({
  slug: 'channelMessageCreated',
  description: 'Trigger for a message in one selected channel.',
  type: 'app',
  event: 'message',
  input: channelMessageInput,
  output: eventOutput,
  async run(args) {
    const value = await channelMessage(args);

    return value?.channel === args.input.channel ? emit(value) : [];
  },
});

const directMessageInput = z.object(selfFilters);

export const directMessageCreated = defineAppTrigger({
  slug: 'directMessageCreated',
  description: 'Trigger for a new direct message.',
  type: 'app',
  event: 'message',
  input: directMessageInput,
  output: eventOutput,
  async run(args) {
    return emit(await directMessage(args));
  },
});

const mentionInput = z.object({
  users: z.array(z.string()).default([]).meta({ label: 'User IDs' }),
  userGroups: z.array(z.string()).default([]).meta({ label: 'User group IDs' }),
  channels: z.array(z.string()).default([]).meta({ label: 'Channel IDs' }),
  ignoreBots: z.boolean().default(false),
  removeMention: z.boolean().default(false),
});

export const channelMentionCreated = defineAppTrigger({
  slug: 'channelMentionCreated',
  description: 'Trigger when selected users or user groups are mentioned in a channel.',
  type: 'app',
  event: 'message',
  input: mentionInput,
  output: eventOutput,
  async run(args) {
    const value = await channelMessage(args);

    if (!value) return [];

    const text = String(value.text ?? '');
    const users = args.input.users.filter((id) => text.includes(`<@${id}>`));
    const groups = args.input.userGroups.filter((id) => text.includes(`<!subteam^${id}`));

    if (!users.length && !groups.length) return [];
    if (!args.input.removeMention) return emit(value);

    let cleanText = text;

    for (const id of users) cleanText = cleanText.replaceAll(`<@${id}>`, '');

    for (const id of groups) {
      cleanText = cleanText.replace(new RegExp(`<!subteam\\^${id}(\\|[^>]*)?>`, 'g'), '');
    }

    return emit({ ...value, clean_text: cleanText.trim() });
  },
});

const reactionInput = z.object({
  emojis: z.array(z.string()).default([]),
  user: z.string().optional().meta({ label: 'User ID' }),
  channels: z.array(z.string()).default([]).meta({ label: 'Channel IDs' }),
});

function reactionTrigger<const TSlug extends string>(
  slug: TSlug,
  eventName: string,
  description: string,
) {
  return defineAppTrigger({
    slug,
    description,
    type: 'app',
    event: eventName,
    input: reactionInput,
    output: eventOutput,
    async run(args) {
      const value = await event(args);

      if (!value) return [];
      if (args.input.user && value.user !== args.input.user) return [];
      if (args.input.emojis.length && !args.input.emojis.includes(String(value.reaction))) {
        return [];
      }

      const itemChannel = eventMap(value.item)?.channel;

      if (args.input.channels.length && !args.input.channels.includes(String(itemChannel))) {
        return [];
      }

      return emit(value);
    },
  });
}

export const reactionAdded = reactionTrigger(
  'reactionAdded',
  'reaction_added',
  'Trigger when a reaction is added.',
);
export const reactionRemoved = reactionTrigger(
  'reactionRemoved',
  'reaction_removed',
  'Trigger when a reaction is removed.',
);

export const channelCreated = defineAppTrigger({
  slug: 'channelCreated',
  description: 'Trigger when a Slack channel is created.',
  type: 'app',
  event: 'channel_created',
  input: emptyInput,
  output: eventOutput,
  async run(args) {
    return emit(await event(args));
  },
});

const commandInput = z.object({
  user,
  commands: z.array(z.string().min(1)).min(1).default(['help']),
  channels: z.array(z.string()).default([]).meta({ label: 'Channel IDs' }),
  ignoreBots: z.boolean().default(true),
});

export const channelCommandCreated = defineAppTrigger({
  slug: 'channelCommandCreated',
  description: 'Trigger for a configured bot command in a channel.',
  type: 'app',
  event: 'message',
  input: commandInput,
  output: eventOutput,
  async run(args) {
    const value = await channelMessage(args);
    const parsed = command(value?.text, args.input.user, args.input.commands);

    return parsed ? emit({ ...value, parsed_command: parsed }) : [];
  },
});

const directMentionInput = z.object({ user, ...selfFilters });

export const directMentionCreated = defineAppTrigger({
  slug: 'directMentionCreated',
  description: 'Trigger when a selected user is mentioned in a direct message.',
  type: 'app',
  event: 'message',
  input: directMentionInput,
  output: eventOutput,
  async run(args) {
    const value = await directMessage(args);

    return String(value?.text ?? '').includes(`<@${args.input.user}>`) ? emit(value) : [];
  },
});

const directCommandInput = commandInput
  .omit({ channels: true })
  .extend({ ignoreSelfMessages: z.boolean().default(false) });

export const directCommandCreated = defineAppTrigger({
  slug: 'directCommandCreated',
  description: 'Trigger for a configured bot command in a direct message.',
  type: 'app',
  event: 'message',
  input: directCommandInput,
  output: eventOutput,
  async run(args) {
    const value = await directMessage(args);
    const parsed = command(value?.text, args.input.user, args.input.commands);

    return parsed ? emit({ ...value, parsed_command: parsed }) : [];
  },
});

export const userJoined = defineAppTrigger({
  slug: 'userJoined',
  description: 'Trigger when a new user joins the workspace.',
  type: 'app',
  event: 'team_join',
  input: emptyInput,
  output: eventOutput,
  async run(args) {
    const value = await event(args);

    if (!value || value.type !== 'team_join') return [];

    return emit(eventMap(value.user));
  },
});

export const messageSaved = defineAppTrigger({
  slug: 'messageSaved',
  description: 'Trigger when the connected user saves a message.',
  type: 'app',
  event: 'star_added',
  input: emptyInput,
  output: eventOutput,
  async run(args) {
    const value = await event(args);

    if (!value || value.type !== 'star_added') return [];

    const item = eventMap(value.item);

    return item?.type === 'message' ? emit(item) : [];
  },
});

export const customEmojiAdded = defineAppTrigger({
  slug: 'customEmojiAdded',
  description: 'Trigger when a custom emoji is added to the workspace.',
  type: 'app',
  event: 'emoji_changed',
  input: emptyInput,
  output: eventOutput,
  async run(args) {
    const value = await event(args);

    if (!value || value.type !== 'emoji_changed' || value.subtype !== 'add') return [];

    return emit({ id: value.name, image: value.value });
  },
});

const modalInput = z.object({
  interactionType: z.enum(['view_submission', 'view_closed']).default('view_submission'),
});

export const modalInteraction = defineAppTrigger({
  slug: 'modalInteraction',
  description: 'Trigger when a Slack modal is submitted or closed.',
  type: 'app',
  event: 'modal_interaction',
  input: modalInput,
  output: eventOutput,
  async run(args) {
    const value = await event(args);

    if (!value || value.type !== args.input.interactionType) return [];

    const safe = Object.fromEntries(Object.entries(value).filter(([key]) => key !== 'token'));

    return emit(safe);
  },
});

export const slackTriggers = [
  messageCreated,
  channelMessageCreated,
  directMessageCreated,
  channelMentionCreated,
  directMentionCreated,
  reactionAdded,
  reactionRemoved,
  channelCreated,
  channelCommandCreated,
  directCommandCreated,
  userJoined,
  messageSaved,
  customEmojiAdded,
  modalInteraction,
];
