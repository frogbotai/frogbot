import { quoted } from 'frogbot/pieces';
import { z } from 'zod';

import { signal } from './client.js';
import { contentType, identifier, meetingIdentifierType } from './config.js';
import { defineAction, defineCustomApiCall } from './define.js';
import { channels, chats, members, teams } from './options.js';
import {
  channel,
  chat,
  member,
  message,
  page,
  recording,
  searchResult,
  transcript,
  user,
} from './schemas.js';

const teamInput = { teamId: identifier.meta({ label: 'Team' }) };
const channelInput = { ...teamInput, channelId: identifier.meta({ label: 'Channel' }) };
const chatInput = { chatId: identifier.meta({ label: 'Chat' }) };
const bodyInput = {
  contentType: contentType.meta({ label: 'Content type' }),
  content: z.string().min(1).meta({ label: 'Message' }),
};

const channelOptions = { teamId: teams, channelId: channels };
const chatOptions = { chatId: chats };

const createChannelInput = z.object({
  ...teamInput,
  channelDisplayName: z.string().trim().min(1).meta({ label: 'Channel name' }),
  channelDescription: z.string().optional().meta({ label: 'Channel description' }),
});

export const createChannel = defineAction({
  slug: 'createChannel',
  label: { en: 'Create channel' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.channelDisplayName,
          (name) => `created Teams channel ${name}`,
          'created a Teams channel',
        )
      : `created ${calls.length} Teams channels`,
  description: 'Create a standard channel in a team.',
  input: createChannelInput,
  output: channel,
  options: { teamId: teams },
  idempotent: false,
  async run({ client, input, req }) {
    return client.request(`/v1.0/teams/${encodeURIComponent(input.teamId)}/channels`, channel, {
      method: 'POST',
      body: { displayName: input.channelDisplayName, description: input.channelDescription },
      signal: signal(req),
    });
  },
});

export const createPrivateChannel = defineAction({
  ...createChannel,
  slug: 'createPrivateChannel',
  label: { en: 'Create private channel' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.channelDisplayName,
          (name) => `created private Teams channel ${name}`,
          'created a private Teams channel',
        )
      : `created ${calls.length} private Teams channels`,
  description: 'Create a private channel in a team.',
  async run({ client, input, req }) {
    return client.request(`/v1.0/teams/${encodeURIComponent(input.teamId)}/channels`, channel, {
      method: 'POST',
      body: {
        displayName: input.channelDisplayName,
        description: input.channelDescription,
        membershipType: 'private',
      },
      signal: signal(req),
    });
  },
});

const sendChannelMessageInput = z.object({ ...channelInput, ...bodyInput });

export const sendChannelMessage = defineAction({
  slug: 'sendChannelMessage',
  label: { en: 'Send channel message' },
  summary: ({ calls }) =>
    calls.length === 1
      ? 'sent a Teams channel message'
      : `sent ${calls.length} Teams channel messages`,
  description: 'Send a top-level message to a channel.',
  input: sendChannelMessageInput,
  output: message,
  options: channelOptions,
  idempotent: false,
  async run({ client, input, req }) {
    return client.request(
      `/v1.0/teams/${encodeURIComponent(input.teamId)}/channels/${encodeURIComponent(input.channelId)}/messages`,
      message,
      {
        method: 'POST',
        body: { body: { content: input.content, contentType: input.contentType } },
        signal: signal(req),
      },
    );
  },
});

const sendChatMessageInput = z.object({ ...chatInput, ...bodyInput });

export const sendChatMessage = defineAction({
  slug: 'sendChatMessage',
  label: { en: 'Send chat message' },
  summary: ({ calls }) =>
    calls.length === 1 ? 'sent a Teams chat message' : `sent ${calls.length} Teams chat messages`,
  description: 'Send a message to an existing chat.',
  input: sendChatMessageInput,
  output: message,
  options: chatOptions,
  idempotent: false,
  async run({ client, input, req }) {
    return client.request(`/v1.0/chats/${encodeURIComponent(input.chatId)}/messages`, message, {
      method: 'POST',
      body: { body: { content: input.content, contentType: input.contentType } },
      signal: signal(req),
    });
  },
});

const replyInput = z.object({ ...channelInput, messageId: identifier, ...bodyInput });

export const replyToChannelMessage = defineAction({
  slug: 'replyToChannelMessage',
  label: { en: 'Reply to channel message' },
  summary: ({ calls }) =>
    calls.length === 1
      ? 'replied to a Teams channel message'
      : `replied to ${calls.length} Teams channel messages`,
  description: 'Reply to an existing channel message.',
  input: replyInput,
  output: message,
  options: channelOptions,
  idempotent: false,
  async run({ client, input, req }) {
    const path = `/v1.0/teams/${encodeURIComponent(input.teamId)}/channels/${encodeURIComponent(input.channelId)}/messages/${encodeURIComponent(input.messageId)}/replies`;

    return client.request(path, message, {
      method: 'POST',
      body: { body: { content: input.content, contentType: input.contentType } },
      signal: signal(req),
    });
  },
});

const createChatInput = z.object({
  ...teamInput,
  members: z.array(identifier).min(1).meta({ label: 'Members' }),
  ...bodyInput,
});

const createChatOutput = z.object({ chat, message });

export const createChatAndSendMessage = defineAction({
  slug: 'createChatAndSendMessage',
  label: { en: 'Create chat and send message' },
  summary: ({ calls }) =>
    calls.length === 1 ? 'started a Teams chat' : `started ${calls.length} Teams chats`,
  description: 'Create a chat and send its first message.',
  input: createChatInput,
  output: createChatOutput,
  options: { teamId: teams, members },
  idempotent: false,
  async run({ client, input, req }) {
    const current = await client.request('/v1.0/me', user, { signal: signal(req) });
    const bindings = [current.id, ...input.members].map((id) => ({
      '@odata.type': '#microsoft.graph.aadUserConversationMember',
      roles: ['owner'],
      'user@odata.bind': `${client.baseUrl}/v1.0/users('${encodeURIComponent(id)}')`,
    }));

    const created = await client.request('/v1.0/chats', chat, {
      method: 'POST',
      body: { chatType: input.members.length === 1 ? 'oneOnOne' : 'group', members: bindings },
      signal: signal(req),
    });

    const sent = await client.request(
      `/v1.0/chats/${encodeURIComponent(created.id)}/messages`,
      message,
      {
        method: 'POST',
        body: { body: { content: input.content, contentType: input.contentType } },
        signal: signal(req),
      },
    );

    return { chat: created, message: sent };
  },
});

const getChatMessageInput = z.object({ ...chatInput, messageId: identifier });

export const getChatMessage = defineAction({
  slug: 'getChatMessage',
  label: { en: 'Get chat message' },
  summary: ({ calls }) =>
    calls.length === 1 ? 'got a Teams chat message' : `got ${calls.length} Teams chat messages`,
  description: 'Get one message from a chat.',
  input: getChatMessageInput,
  output: message,
  options: chatOptions,
  idempotent: true,
  async run({ client, input, req }) {
    return client.request(
      `/v1.0/chats/${encodeURIComponent(input.chatId)}/messages/${encodeURIComponent(input.messageId)}`,
      message,
      { signal: signal(req) },
    );
  },
});

const deleteChatMessageOutput = z.object({
  success: z.literal(true),
  messageId: z.string(),
  chatId: z.string(),
});

export const deleteChatMessage = defineAction({
  slug: 'deleteChatMessage',
  label: { en: 'Delete chat message' },
  summary: ({ calls }) =>
    calls.length === 1
      ? 'deleted a Teams chat message'
      : `deleted ${calls.length} Teams chat messages`,
  description: 'Soft-delete a chat message sent by the current user.',
  input: getChatMessageInput,
  output: deleteChatMessageOutput,
  options: chatOptions,
  idempotent: true,
  async run({ client, input, req }) {
    const current = await client.request('/v1.0/me', user, { signal: signal(req) });
    const path = `/v1.0/users/${encodeURIComponent(current.id)}/chats/${encodeURIComponent(input.chatId)}/messages/${encodeURIComponent(input.messageId)}/softDelete`;

    await client.request(path, z.object({}), { method: 'POST', body: {}, signal: signal(req) });

    return { success: true, messageId: input.messageId, chatId: input.chatId };
  },
});

const getChannelMessageInput = z.object({
  ...channelInput,
  messageId: identifier,
  replyId: identifier.optional(),
});

export const getChannelMessage = defineAction({
  slug: 'getChannelMessage',
  label: { en: 'Get channel message' },
  summary: ({ calls }) =>
    calls.length === 1
      ? 'got a Teams channel message'
      : `got ${calls.length} Teams channel messages`,
  description: 'Get a channel message or one of its replies.',
  input: getChannelMessageInput,
  output: message,
  options: channelOptions,
  idempotent: true,
  async run({ client, input, req }) {
    const root = `/v1.0/teams/${encodeURIComponent(input.teamId)}/channels/${encodeURIComponent(input.channelId)}/messages/${encodeURIComponent(input.messageId)}`;
    const path = input.replyId ? `${root}/replies/${encodeURIComponent(input.replyId)}` : root;

    return client.request(path, message, { signal: signal(req) });
  },
});

const findChannelInput = z.object({ ...teamInput, channelName: z.string().trim().min(1) });

export const findChannel = defineAction({
  slug: 'findChannel',
  label: { en: 'Find channel' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.channelName,
          (name) => `searched Teams for channel ${name}`,
          'searched Teams for a channel',
        )
      : `searched Teams channels ${calls.length} times`,
  description: 'Find channels by exact display name.',
  input: findChannelInput,
  output: searchResult(channel),
  options: { teamId: teams },
  idempotent: true,
  async run({ client, input, req }) {
    const escaped = input.channelName.replaceAll("'", "''");
    const result = await client.request(
      `/v1.0/teams/${encodeURIComponent(input.teamId)}/allChannels`,
      page(channel),
      { query: { $filter: `displayName eq '${escaped}'` }, signal: signal(req) },
    );

    return { found: result.value.length > 0, result: result.value };
  },
});

const findMemberInput = z.object({
  ...teamInput,
  searchBy: z.enum(['email', 'name']).default('email'),
  searchValue: z.string().trim().min(1),
});

export const findTeamMember = defineAction({
  slug: 'findTeamMember',
  label: { en: 'Find team member' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.searchValue,
          (value) => `searched Teams for member ${value}`,
          'searched Teams for a member',
        )
      : `searched Teams members ${calls.length} times`,
  description: 'Find team members by exact email or display name.',
  input: findMemberInput,
  output: searchResult(member),
  options: { teamId: teams },
  idempotent: true,
  async run({ client, input, req }) {
    const escaped = input.searchValue.replaceAll("'", "''");
    const field = input.searchBy === 'email' ? 'email' : 'displayName';
    const result = await client.request(
      `/v1.0/teams/${encodeURIComponent(input.teamId)}/members`,
      page(member),
      {
        query: { $filter: `microsoft.graph.aadUserConversationMember/${field} eq '${escaped}'` },
        signal: signal(req),
      },
    );

    return { found: result.value.length > 0, result: result.value };
  },
});

const meetingInput = {
  meetingIdentifierType,
  meetingIdentifierValue: identifier,
};

const transcriptInput = z.object({ ...meetingInput, transcriptId: identifier.optional() });
const transcriptOutput = z.union([z.object({ content: z.string() }), page(transcript)]);

export const getMeetingTranscript = defineAction({
  slug: 'getMeetingTranscript',
  label: { en: 'Get meeting transcript' },
  summary: ({ calls }) =>
    calls.length === 1
      ? 'got a Teams meeting transcript'
      : `got ${calls.length} Teams meeting transcripts`,
  description: 'List meeting transcripts or retrieve VTT transcript text.',
  input: transcriptInput,
  output: transcriptOutput,
  idempotent: true,
  async run({ client, input, req }) {
    const meetingId = await client.meetingId(
      input.meetingIdentifierType,
      input.meetingIdentifierValue,
      signal(req),
    );

    const root = `/v1.0/me/onlineMeetings/${encodeURIComponent(meetingId)}/transcripts`;

    if (!input.transcriptId) return client.request(root, page(transcript), { signal: signal(req) });

    const content = await client.text(`${root}/${encodeURIComponent(input.transcriptId)}/content`, {
      headers: { accept: 'text/vtt' },
      signal: signal(req),
    });

    return { content };
  },
});

const recordingInput = z.object({ ...meetingInput, recordingId: identifier.optional() });
const recordingOutput = z.union([recording, page(recording)]);

export const getMeetingRecording = defineAction({
  slug: 'getMeetingRecording',
  label: { en: 'Get meeting recording' },
  summary: ({ calls }) =>
    calls.length === 1
      ? 'got a Teams meeting recording'
      : `got ${calls.length} Teams meeting recordings`,
  description: 'List meeting recordings or retrieve recording metadata.',
  input: recordingInput,
  output: recordingOutput,
  idempotent: true,
  async run({ client, input, req }) {
    const meetingId = await client.meetingId(
      input.meetingIdentifierType,
      input.meetingIdentifierValue,
      signal(req),
    );

    const root = `/v1.0/me/onlineMeetings/${encodeURIComponent(meetingId)}/recordings`;

    return input.recordingId
      ? client.request(`${root}/${encodeURIComponent(input.recordingId)}`, recording, {
          signal: signal(req),
        })
      : client.request(root, page(recording), { signal: signal(req) });
  },
});

export const customApiCall = defineCustomApiCall({
  name: 'Microsoft Graph',
  description: 'Make an authenticated request within Microsoft Graph v1.0.',
  baseUrl: (client) => `${client.baseUrl}/v1.0`,
  authorize: ({ client, url, headers }) => client.authorize(url, headers),
});

export const microsoftTeamsActionDefinitions = [
  createChannel,
  sendChannelMessage,
  sendChatMessage,
  replyToChannelMessage,
  createChatAndSendMessage,
  createPrivateChannel,
  getChatMessage,
  deleteChatMessage,
  getChannelMessage,
  findChannel,
  findTeamMember,
  getMeetingTranscript,
  getMeetingRecording,
  customApiCall,
];
