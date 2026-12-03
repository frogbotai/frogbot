import { z } from 'zod';

import { slackResponse, slackValues } from './client.js';
import { defineAction, defineCustomApiCall } from './define.js';
import {
  blocks,
  channel,
  channelName,
  messageResult,
  normalizeTimestamp,
  timestamp,
  user,
} from './fields.js';
import { getFile, upload, uploadFile } from './fileActions.js';
import { loadSlackFile, slackFile } from './files.js';
import { channelOptions, userOptions } from './options.js';
import {
  findUserByEmail,
  findUserByHandle,
  findUserById,
  getUserGroupByHandle,
  listUsers,
  setUserStatus,
  updateProfile,
  updateUserGroupMembers,
} from './users.js';

const messageFields = {
  text: z.string().min(1),
  username: z.string().optional(),
  profilePicture: z.url().optional(),
  iconEmoji: z.string().optional(),
  blocks,
  unfurlLinks: z.boolean().default(true),
};

const sendDirectMessageInput = z.object({ userId: user, ...messageFields });

export const sendDirectMessage = defineAction({
  slug: 'sendDirectMessage',
  label: { en: 'Send direct message' },
  summary: ({ calls }) =>
    calls.length === 1
      ? 'sent a Slack direct message'
      : `sent ${calls.length} Slack direct messages`,
  description: 'Send a direct message to a Slack user.',
  input: sendDirectMessageInput,
  output: messageResult,
  idempotent: false,
  options: { userId: userOptions },
  async run({ client, input }) {
    return client.request('chat.postMessage', {
      channel: input.userId,
      text: input.text,
      username: input.username,
      icon_url: input.profilePicture,
      icon_emoji: input.iconEmoji,
      blocks: input.blocks,
      unfurl_links: input.unfurlLinks,
    });
  },
});

const sendChannelInput = z
  .object({
    channel,
    text: z.string().optional(),
    sendAsBot: z.boolean().default(true),
    threadTimestamp: timestamp.optional(),
    username: z.string().optional(),
    profilePicture: z.url().optional(),
    iconEmoji: z.string().optional(),
    file: slackFile.optional(),
    replyBroadcast: z.boolean().default(false),
    unfurlLinks: z.boolean().default(true),
    blocks,
  })
  .refine(({ text, blocks: value }) => Boolean(text) || value.length > 0, {
    message: 'A message or Block Kit blocks are required.',
  });

export const sendChannelMessage = defineAction({
  slug: 'sendChannelMessage',
  label: { en: 'Send channel message' },
  summary: ({ calls }) => {
    if (calls.length > 1) return `sent ${calls.length} Slack messages`;

    const name = channelName(calls[0].input.channel);

    return name ? `sent a Slack message to '${name}'` : 'sent a Slack message';
  },
  description: 'Send a message and optional file to a Slack channel.',
  input: sendChannelInput,
  output: slackResponse,
  idempotent: false,
  options: { channel: channelOptions },
  async run({ client, input, req, overrideAccess }) {
    const token = input.sendAsBot ? 'bot' : 'user';

    if (input.file) {
      const file = await loadSlackFile(req, input.file, overrideAccess);

      return upload({
        client,
        file,
        channelId: input.channel,
        initialComment: input.text,
        threadTimestamp: input.threadTimestamp
          ? normalizeTimestamp(input.threadTimestamp)
          : undefined,
        token,
        signal: req.signal,
      });
    }

    return client.request(
      'chat.postMessage',
      {
        channel: input.channel,
        text: input.text,
        thread_ts: input.threadTimestamp ? normalizeTimestamp(input.threadTimestamp) : undefined,
        username: input.username,
        icon_url: input.profilePicture,
        icon_emoji: input.iconEmoji,
        reply_broadcast: input.replyBroadcast,
        unfurl_links: input.unfurlLinks,
        blocks: input.blocks,
      },
      token,
    );
  },
});

const addReactionInput = z.object({
  channel,
  timestamp,
  reaction: z.string().min(1),
  reactAsUser: z.boolean().default(false),
});

export const addReaction = defineAction({
  slug: 'addReaction',
  label: { en: 'Add reaction' },
  summary: ({ calls }) =>
    calls.length === 1
      ? `reacted with :${calls[0].input.reaction.replace(/:/g, '')}: in Slack`
      : `added ${calls.length} Slack reactions`,
  description: 'Add an emoji reaction to a message.',
  input: addReactionInput,
  output: slackResponse,
  idempotent: true,
  options: { channel: channelOptions },
  async run({ client, input }) {
    return client.request(
      'reactions.add',
      {
        channel: input.channel,
        timestamp: normalizeTimestamp(input.timestamp),
        name: input.reaction,
      },
      input.reactAsUser ? 'user' : 'bot',
    );
  },
});

const searchMessagesInput = z.object({ query: z.string().min(1) });

export const searchMessages = defineAction({
  slug: 'searchMessages',
  label: { en: 'Search messages' },
  summary: ({ calls }) =>
    calls.length === 1
      ? `searched Slack for '${calls[0].input.query}'`
      : `searched Slack ${calls.length} times`,
  description: 'Search all Slack messages matching a query.',
  input: searchMessagesInput,
  output: slackValues,
  idempotent: true,
  async run({ client, input }) {
    const matches: Record<string, unknown>[] = [];
    let cursor: string | undefined = '*';

    do {
      const response = await client.request(
        'search.messages',
        { query: input.query, count: 100, cursor },
        'user',
      );

      const messages = response.messages;

      if (!messages || typeof messages !== 'object') break;

      if ('matches' in messages && Array.isArray(messages.matches)) {
        for (const match of messages.matches) {
          if (match && typeof match === 'object' && !Array.isArray(match)) {
            matches.push(Object.fromEntries(Object.entries(match)));
          }
        }
      }

      const pagination = 'pagination' in messages ? messages.pagination : undefined;

      cursor =
        pagination && typeof pagination === 'object' && 'next_cursor' in pagination
          ? String(pagination.next_cursor || '') || undefined
          : undefined;
    } while (cursor);

    return matches;
  },
});

const updateMessageInput = z.object({ channel, timestamp, text: z.string().min(1), blocks });

export const updateMessage = defineAction({
  slug: 'updateMessage',
  label: { en: 'Update message' },
  summary: ({ calls }) => {
    if (calls.length > 1) return `updated ${calls.length} Slack messages`;

    const name = channelName(calls[0].input.channel);

    return name ? `updated a Slack message in '${name}'` : 'updated a Slack message';
  },
  description: 'Update an existing Slack message.',
  input: updateMessageInput,
  output: slackResponse,
  idempotent: true,
  options: { channel: channelOptions },
  async run({ client, input }) {
    return client.request('chat.update', {
      channel: input.channel,
      ts: normalizeTimestamp(input.timestamp),
      text: input.text,
      blocks: input.blocks,
    });
  },
});

const deleteMessageInput = z.object({ channel, timestamp });

export const deleteMessage = defineAction({
  slug: 'deleteMessage',
  label: { en: 'Delete message' },
  summary: ({ calls }) => {
    if (calls.length > 1) return `deleted ${calls.length} Slack messages`;

    const name = channelName(calls[0].input.channel);

    return name ? `deleted a Slack message in '${name}'` : 'deleted a Slack message';
  },
  description: 'Delete a Slack message after confirming it exists.',
  input: deleteMessageInput,
  output: slackResponse,
  idempotent: false,
  options: { channel: channelOptions },
  async run({ client, input }) {
    const ts = normalizeTimestamp(input.timestamp);
    const history = await client.request(
      'conversations.history',
      { channel: input.channel, oldest: ts, limit: 1, inclusive: true },
      'user',
    );

    if (!Array.isArray(history.messages) || history.messages.length === 0) {
      throw new Error('No message found for the provided timestamp.');
    }

    return client.request('chat.delete', { channel: input.channel, ts }, 'user');
  },
});

const createChannelInput = z.object({
  channelName: z.string().min(1),
  isPrivate: z.boolean().default(false),
});

export const createChannel = defineAction({
  slug: 'createChannel',
  label: { en: 'Create channel' },
  summary: ({ calls }) =>
    calls.length === 1
      ? `created Slack channel '#${calls[0].input.channelName.replace(/^#/, '')}'`
      : `created ${calls.length} Slack channels`,
  description: 'Create a public or private Slack channel.',
  input: createChannelInput,
  output: slackResponse,
  idempotent: false,
  async run({ client, input }) {
    return client.request('conversations.create', {
      name: input.channelName,
      is_private: input.isPrivate,
    });
  },
});

const getChannelHistoryInput = z.object({
  channel,
  oldest: z.number().optional(),
  latest: z.number().optional(),
  inclusive: z.boolean().default(false),
  includeAllMetadata: z.boolean().default(false),
});

export const getChannelHistory = defineAction({
  slug: 'getChannelHistory',
  label: { en: 'Get channel history' },
  summary: ({ calls }) => {
    if (calls.length > 1) return `read ${calls.length} Slack channels`;

    const name = channelName(calls[0].input.channel);

    return name ? `read Slack channel '${name}'` : 'read a Slack channel';
  },
  description: 'Get all messages in a channel between optional timestamps.',
  input: getChannelHistoryInput,
  output: slackValues,
  idempotent: true,
  options: { channel: channelOptions },
  async run({ client, input }) {
    return client.paginate({
      path: 'conversations.history',
      item: 'messages',
      body: {
        channel: input.channel,
        oldest: input.oldest,
        latest: input.latest,
        inclusive: input.inclusive,
        include_all_metadata: input.includeAllMetadata,
        limit: 200,
      },
    });
  },
});

const markdownToSlackInput = z.object({ markdown: z.string() });
const markdownToSlackOutput = z.object({ text: z.string() });

export const markdownToSlack = defineAction({
  slug: 'markdownToSlack',
  label: { en: 'Convert Markdown to mrkdwn' },
  summary: ({ calls }) =>
    calls.length === 1
      ? 'converted Markdown for Slack'
      : `converted Markdown for Slack ${calls.length} times`,
  description: 'Convert Markdown text to Slack mrkdwn.',
  input: markdownToSlackInput,
  output: markdownToSlackOutput,
  idempotent: true,
  run({ input }) {
    const text = input.markdown
      .replace(/\[([^\]]+)]\((https?:\/\/[^)]+)\)/g, '<$2|$1>')
      .replace(/\*\*([^*]+)\*\*/g, '*$1*')
      .replace(/^[-+] /gm, '• ');

    return Promise.resolve({ text });
  },
});

const listThreadMessagesInput = z.object({ channel, threadTimestamp: timestamp });

export const listThreadMessages = defineAction({
  slug: 'listThreadMessages',
  label: { en: 'List thread messages' },
  summary: ({ calls }) => {
    if (calls.length > 1) return `read ${calls.length} Slack threads`;

    const name = channelName(calls[0].input.channel);

    return name ? `read a Slack thread in '${name}'` : 'read a Slack thread';
  },
  description: 'Retrieve all messages in a Slack thread.',
  input: listThreadMessagesInput,
  output: slackValues,
  idempotent: true,
  options: { channel: channelOptions },
  async run({ client, input }) {
    return client.paginate({
      path: 'conversations.replies',
      item: 'messages',
      body: { channel: input.channel, ts: normalizeTimestamp(input.threadTimestamp) },
    });
  },
});

const setChannelTopicInput = z.object({ channel, topic: z.string() });

export const setChannelTopic = defineAction({
  slug: 'setChannelTopic',
  label: { en: 'Set channel topic' },
  summary: ({ calls }) => {
    if (calls.length > 1) return `set ${calls.length} Slack channel topics`;

    const name = channelName(calls[0].input.channel);

    return name ? `set the topic of Slack channel '${name}'` : 'set a Slack channel topic';
  },
  description: 'Set a Slack channel topic.',
  input: setChannelTopicInput,
  output: slackResponse,
  idempotent: true,
  options: { channel: channelOptions },
  async run({ client, input }) {
    return client.request('conversations.setTopic', input);
  },
});

const getMessageInput = z.object({ channel, timestamp });

export const getMessage = defineAction({
  slug: 'getMessage',
  label: { en: 'Get message' },
  summary: ({ calls }) => {
    if (calls.length > 1) return `got ${calls.length} Slack messages`;

    const name = channelName(calls[0].input.channel);

    return name ? `got a Slack message in '${name}'` : 'got a Slack message';
  },
  description: 'Get a Slack message by channel and timestamp.',
  input: getMessageInput,
  output: slackResponse,
  idempotent: true,
  options: { channel: channelOptions },
  async run({ client, input }) {
    return client.request('conversations.history', {
      channel: input.channel,
      oldest: normalizeTimestamp(input.timestamp),
      limit: 1,
      inclusive: true,
    });
  },
});

const inviteUserToChannelInput = z.object({ channel, userId: user });

export const inviteUserToChannel = defineAction({
  slug: 'inviteUserToChannel',
  label: { en: 'Invite user to channel' },
  summary: ({ calls }) => {
    if (calls.length > 1) return `sent ${calls.length} Slack channel invites`;

    const name = channelName(calls[0].input.channel);

    return name ? `invited a user to Slack channel '${name}'` : 'invited a user to a Slack channel';
  },
  description: 'Invite an existing user to a Slack channel.',
  input: inviteUserToChannelInput,
  output: slackResponse,
  idempotent: false,
  options: { channel: channelOptions, userId: userOptions },
  async run({ client, input }) {
    return client.request('conversations.invite', { channel: input.channel, users: input.userId });
  },
});

export const customApiCall = defineCustomApiCall({
  name: 'Slack',
  baseUrl: 'https://slack.com/api',
  path: /^\/[a-zA-Z][a-zA-Z0-9._-]*$/,
  authorize: ({ client, headers }) => client.authorize(headers),
  check({ body }) {
    if (body && typeof body === 'object' && 'ok' in body && body.ok === false) {
      throw new Error(`Slack API error: ${'error' in body ? String(body.error) : 'unknown_error'}`);
    }
  },
});

export const slackActions = [
  addReaction,
  sendDirectMessage,
  sendChannelMessage,
  uploadFile,
  getFile,
  searchMessages,
  findUserByEmail,
  findUserByHandle,
  findUserById,
  listUsers,
  updateMessage,
  deleteMessage,
  createChannel,
  updateProfile,
  getChannelHistory,
  setUserStatus,
  markdownToSlack,
  listThreadMessages,
  setChannelTopic,
  getMessage,
  inviteUserToChannel,
  getUserGroupByHandle,
  updateUserGroupMembers,
  customApiCall,
];
