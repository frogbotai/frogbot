import type { PieceActionDefinition } from 'frogbot/pieces';
import { quoted } from 'frogbot/pieces';
import { z } from 'zod';

import { type DiscordClient, discordObject } from './client.js';
import { channelId, type DiscordOptions, guildId, roleId } from './config.js';
import { defineAction, defineCustomApiCall } from './define.js';
import { discordAttachment, loadDiscordAttachment } from './files.js';
import { channelOptions, guildOptions, roleOptions } from './options.js';

type ActionDefinition<TSchema extends z.ZodType> = PieceActionDefinition<
  TSchema,
  typeof success,
  DiscordOptions,
  DiscordClient
>;

type ActionOptions<TSchema extends z.ZodType> = NonNullable<ActionDefinition<TSchema>['options']>;

const success = z.object({ success: z.boolean() });
const createdChannel = success.extend({ channel: z.object({ id: z.string(), name: z.string() }) });
const createdRole = success.extend({ role: z.object({ id: z.string(), name: z.string() }) });
const optionsOutput = z.array(z.object({ label: z.string(), value: z.string() }));
const memberInput = z.object({ guildId, userId: z.string().min(1) });
const memberRoleInput = memberInput.extend({ roleId });

function statusAction<const TSlug extends string, TSchema extends z.ZodType>({
  slug,
  label,
  summary,
  description,
  input,
  method,
  path,
  options,
  idempotent = true,
}: {
  slug: TSlug;
  label: string;
  summary: ActionDefinition<TSchema>['summary'];
  description: string;
  input: TSchema;
  method: string;
  path: (input: z.output<TSchema>) => string;
  options: ActionOptions<TSchema>;
  idempotent?: boolean;
}) {
  return defineAction({
    slug,
    label: { en: label },
    summary,
    description,
    input,
    output: success,
    idempotent,
    options,
    async run({ client, input: value }) {
      await client.request({ method, path: path(value) });

      return { success: true };
    },
  });
}

const sendMessageInput = z
  .object({
    channelId,
    message: z.string().min(1).optional(),
    attachments: z.array(discordAttachment).default([]),
  })
  .refine(({ message, attachments }) => message !== undefined || attachments.length > 0, {
    message: 'A message or attachment is required.',
  });

export const sendMessage = defineAction({
  slug: 'sendMessage',
  label: { en: 'Send message' },
  summary: ({ calls }) =>
    calls.length === 1 ? 'sent a Discord message' : `sent ${calls.length} Discord messages`,
  description: 'Send a bot-authored message and optional file attachments to a channel.',
  input: sendMessageInput,
  output: discordObject,
  idempotent: false,
  options: { channelId: channelOptions },
  async run({ client, input, req, overrideAccess }) {
    const form = new FormData();

    if (input.message !== undefined) form.set('content', input.message);

    const attachments = await Promise.all(
      input.attachments.map((attachment) => loadDiscordAttachment(req, attachment, overrideAccess)),
    );

    attachments.forEach((attachment, index) => {
      form.append(
        `files[${index}]`,
        new Blob([attachment.data], { type: attachment.type }),
        attachment.name,
      );
    });

    const response = await client.request({
      method: 'POST',
      path: `/channels/${encodeURIComponent(input.channelId)}/messages`,
      body: form,
    });

    return discordObject.parse(response.body);
  },
});

const requestApprovalInput = z.object({
  channelId,
  message: z.string().min(1),
  reviewUrl: z.url(),
  buttonLabel: z.string().min(1).default('Review request'),
});

export const requestApproval = defineAction({
  slug: 'requestApproval',
  label: { en: 'Request approval' },
  summary: ({ calls }) =>
    calls.length === 1
      ? 'sent a Discord approval request'
      : `sent ${calls.length} Discord approval requests`,
  description: 'Send a message with a link to a workflow-provided approval page.',
  input: requestApprovalInput,
  output: discordObject,
  idempotent: false,
  options: { channelId: channelOptions },
  async run({ client, input }) {
    const response = await client.request({
      method: 'POST',
      path: `/channels/${encodeURIComponent(input.channelId)}/messages`,
      body: {
        content: input.message,
        components: [
          {
            type: 1,
            components: [{ type: 2, style: 5, label: input.buttonLabel, url: input.reviewUrl }],
          },
        ],
      },
    });

    return discordObject.parse(response.body);
  },
});

const webhookInput = z.object({
  webhookUrl: z.url().refine(
    (value) => {
      const url = new URL(value);

      return (
        ['discord.com', 'discordapp.com'].includes(url.hostname) &&
        /^\/api\/webhooks\/\d+\/[^/]+$/.test(url.pathname) &&
        !url.username &&
        !url.password
      );
    },
    {
      message: 'Webhook URL must be a Discord incoming webhook URL.',
    },
  ),
  username: z.string().optional(),
  content: z.string(),
  avatarUrl: z.url().optional(),
  embeds: z.array(discordObject).default([]),
  tts: z.boolean().default(false),
});

export const sendWebhookMessage = defineAction({
  slug: 'sendWebhookMessage',
  label: { en: 'Send webhook message' },
  summary: ({ calls }) =>
    calls.length === 1
      ? 'sent a Discord webhook message'
      : `sent ${calls.length} Discord webhook messages`,
  description: 'Send a message through a Discord incoming webhook.',
  input: webhookInput,
  output: success,
  idempotent: false,
  async run({ client, input }) {
    await client.request({
      method: 'POST',
      path: input.webhookUrl,
      authenticated: false,
      body: {
        username: input.username,
        content: input.content,
        avatar_url: input.avatarUrl,
        embeds: input.embeds,
        tts: input.tts,
      },
    });

    return { success: true };
  },
});

export const addRoleToMember = statusAction({
  slug: 'addRoleToMember',
  label: 'Add role to member',
  summary: ({ calls }) =>
    calls.length === 1
      ? 'added a Discord role to a member'
      : `added ${calls.length} Discord roles to members`,
  description: 'Add a role to a guild member.',
  input: memberRoleInput,
  method: 'PUT',
  path: ({ guildId, userId, roleId }) =>
    `/guilds/${encodeURIComponent(guildId)}/members/${encodeURIComponent(userId)}/roles/${encodeURIComponent(roleId)}`,
  options: { guildId: guildOptions, roleId: roleOptions },
});

export const removeRoleFromMember = statusAction({
  slug: 'removeRoleFromMember',
  label: 'Remove role from member',
  summary: ({ calls }) =>
    calls.length === 1
      ? 'removed a Discord role from a member'
      : `removed ${calls.length} Discord roles from members`,
  description: 'Remove a role from a guild member.',
  input: memberRoleInput,
  method: 'DELETE',
  path: ({ guildId, userId, roleId }) =>
    `/guilds/${encodeURIComponent(guildId)}/members/${encodeURIComponent(userId)}/roles/${encodeURIComponent(roleId)}`,
  options: { guildId: guildOptions, roleId: roleOptions },
});

export const removeMember = statusAction({
  slug: 'removeMember',
  label: 'Remove member',
  summary: ({ calls }) =>
    calls.length === 1
      ? 'removed a member from a Discord server'
      : `removed ${calls.length} members from Discord servers`,
  description: 'Remove a member from a guild.',
  input: memberInput,
  method: 'DELETE',
  path: ({ guildId, userId }) =>
    `/guilds/${encodeURIComponent(guildId)}/members/${encodeURIComponent(userId)}`,
  options: { guildId: guildOptions },
});

const listMembersInput = z.object({
  guildId,
  search: z.string(),
  limit: z.number().int().min(1).max(1000).default(1000),
});

export const listMembers = defineAction({
  slug: 'listMembers',
  label: { en: 'List members' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.search,
          (search) => `listed Discord members matching ${search}`,
          'listed Discord members',
        )
      : `listed Discord members ${calls.length} times`,
  description: 'List guild members as user choices.',
  input: listMembersInput,
  output: optionsOutput,
  idempotent: true,
  options: { guildId: guildOptions },
  async run({ client, input }) {
    const members: unknown[] = [];
    let after: string | undefined;

    do {
      const query = new URLSearchParams({ limit: String(input.limit) });

      if (after) query.set('after', after);

      const response = await client.request({
        path: `/guilds/${encodeURIComponent(input.guildId)}/members?${query}`,
      });

      const page = Array.isArray(response.body) ? response.body : [];

      members.push(...page);

      after =
        page.length === input.limit
          ? String((page.at(-1) as { user?: { id?: unknown } } | undefined)?.user?.id ?? '') ||
            undefined
          : undefined;
    } while (after);

    return members.flatMap((member) => {
      if (!member || typeof member !== 'object' || !('user' in member)) return [];

      const user = member.user;

      if (!user || typeof user !== 'object' || !('id' in user) || !('username' in user)) return [];
      if (typeof user.id !== 'string' || typeof user.username !== 'string') return [];
      if (!user.username.toLowerCase().includes(input.search.toLowerCase())) return [];

      return [{ label: user.username, value: user.id }];
    });
  },
});

const renameChannelInput = z.object({ channelId, name: z.string().min(1) });

export const renameChannel = defineAction({
  slug: 'renameChannel',
  label: { en: 'Rename channel' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.name,
          (name) => `renamed a Discord channel to ${name}`,
          'renamed a Discord channel',
        )
      : `renamed ${calls.length} Discord channels`,
  description: 'Rename a Discord channel.',
  input: renameChannelInput,
  output: discordObject,
  idempotent: true,
  options: { channelId: channelOptions },
  async run({ client, input }) {
    const response = await client.request({
      method: 'PATCH',
      path: `/channels/${encodeURIComponent(input.channelId)}`,
      body: { name: input.name },
    });

    return discordObject.parse(response.body);
  },
});

const createChannelInput = z.object({
  guildId,
  name: z.string().min(1),
  topic: z.string().optional(),
});

export const createChannel = defineAction({
  slug: 'createChannel',
  label: { en: 'Create channel' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.name,
          (name) => `created Discord channel ${name}`,
          'created a Discord channel',
        )
      : `created ${calls.length} Discord channels`,
  description: 'Create a channel in a guild.',
  input: createChannelInput,
  output: createdChannel,
  idempotent: false,
  options: { guildId: guildOptions },
  async run({ client, input }) {
    const response = await client.request({
      method: 'POST',
      path: `/guilds/${encodeURIComponent(input.guildId)}/channels`,
      body: { name: input.name, topic: input.topic },
    });

    const channel = z.object({ id: z.string(), name: z.string() }).parse(response.body);

    return { success: true, channel };
  },
});

const deleteChannelInput = z.object({ channelId });

export const deleteChannel = defineAction({
  slug: 'deleteChannel',
  label: { en: 'Delete channel' },
  summary: ({ calls }) =>
    calls.length === 1 ? 'deleted a Discord channel' : `deleted ${calls.length} Discord channels`,
  description: 'Permanently delete a Discord channel.',
  input: deleteChannelInput,
  output: discordObject,
  idempotent: true,
  options: { channelId: channelOptions },
  async run({ client, input }) {
    const response = await client.request({
      method: 'DELETE',
      path: `/channels/${encodeURIComponent(input.channelId)}`,
    });

    return discordObject.parse(response.body);
  },
});

const findChannelInput = z.object({ guildId, name: z.string().min(1) });
const findChannelOutput = z.object({ success: z.boolean(), channelId: z.string().optional() });

export const findChannel = defineAction({
  slug: 'findChannel',
  label: { en: 'Find channel' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.name,
          (name) => `looked up Discord channel ${name}`,
          'looked up a Discord channel',
        )
      : `looked up ${calls.length} Discord channels`,
  description: 'Find a guild channel by exact name.',
  input: findChannelInput,
  output: findChannelOutput,
  idempotent: true,
  options: { guildId: guildOptions },
  async run({ client, input }) {
    const response = await client.request({
      path: `/guilds/${encodeURIComponent(input.guildId)}/channels`,
    });

    const channels = Array.isArray(response.body) ? response.body : [];
    const channel = channels.find(
      (value) => value && typeof value === 'object' && value.name === input.name,
    );

    const id =
      channel && typeof channel === 'object' && typeof channel.id === 'string'
        ? channel.id
        : undefined;

    return { success: id !== undefined, channelId: id };
  },
});

const moderationInput = memberInput.extend({ reason: z.string().optional() });

function moderationAction<const TSlug extends string>(
  method: string,
  slug: TSlug,
  resource: 'bans',
) {
  const verb = method === 'PUT' ? 'banned' : 'unbanned';

  return defineAction({
    slug,
    label: { en: method === 'PUT' ? 'Ban member' : 'Unban member' },
    summary: ({ calls }) =>
      calls.length === 1 ? `${verb} a Discord member` : `${verb} ${calls.length} Discord members`,
    description: `${method === 'PUT' ? 'Ban' : 'Unban'} a guild member.`,
    input: moderationInput,
    output: success,
    idempotent: true,
    options: { guildId: guildOptions },
    async run({ client, input }) {
      await client.request({
        method,
        path: `/guilds/${encodeURIComponent(input.guildId)}/${resource}/${encodeURIComponent(input.userId)}`,
        headers: input.reason ? { 'X-Audit-Log-Reason': input.reason } : undefined,
      });

      return { success: true };
    },
  });
}

export const unbanMember = moderationAction('DELETE', 'unbanMember', 'bans');
export const banMember = moderationAction('PUT', 'banMember', 'bans');

const createRoleInput = z.object({
  guildId,
  name: z.string().min(1),
  color: z.coerce.number().int().min(0).max(0xffffff).optional(),
  displaySeparately: z.boolean().optional(),
  mentionable: z.boolean().optional(),
  reason: z.string().optional(),
});

export const createRole = defineAction({
  slug: 'createRole',
  label: { en: 'Create role' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.name,
          (name) => `created Discord role ${name}`,
          'created a Discord role',
        )
      : `created ${calls.length} Discord roles`,
  description: 'Create a role in a guild.',
  input: createRoleInput,
  output: createdRole,
  idempotent: false,
  options: { guildId: guildOptions },
  async run({ client, input }) {
    const response = await client.request({
      method: 'POST',
      path: `/guilds/${encodeURIComponent(input.guildId)}/roles`,
      headers: input.reason ? { 'X-Audit-Log-Reason': input.reason } : undefined,
      body: {
        name: input.name,
        color: input.color,
        hoist: input.displaySeparately,
        mentionable: input.mentionable,
      },
    });

    const role = z.object({ id: z.string(), name: z.string() }).parse(response.body);

    return { success: true, role };
  },
});

const deleteRoleInput = z.object({ guildId, roleId, reason: z.string().optional() });

export const deleteRole = defineAction({
  slug: 'deleteRole',
  label: { en: 'Delete role' },
  summary: ({ calls }) =>
    calls.length === 1 ? 'deleted a Discord role' : `deleted ${calls.length} Discord roles`,
  description: 'Delete a role from a guild.',
  input: deleteRoleInput,
  output: success,
  idempotent: true,
  options: { guildId: guildOptions, roleId: roleOptions },
  async run({ client, input }) {
    await client.request({
      method: 'DELETE',
      path: `/guilds/${encodeURIComponent(input.guildId)}/roles/${encodeURIComponent(input.roleId)}`,
      headers: input.reason ? { 'X-Audit-Log-Reason': input.reason } : undefined,
    });

    return { success: true };
  },
});

export const customApiCall = defineCustomApiCall({
  name: 'Discord',
  baseUrl: (client) => client.apiUrl,
  authorize: ({ client, url, headers }) => client.authorize(url, headers),
});
