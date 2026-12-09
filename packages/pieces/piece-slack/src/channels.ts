import { quoted } from 'frogbot/pieces';
import { z } from 'zod';

import { slackResponse } from './client.js';
import { defineAction } from './define.js';
import { channel, channelName, tagged, user } from './fields.js';
import { channelOptions, userOptions } from './options.js';

const createChannelInput = z.object({
  channelName: z.string().min(1),
  isPrivate: z.boolean().default(false),
});

export const createChannel = defineAction({
  slug: 'createChannel',
  label: { en: 'Create channel' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          tagged('#', calls[0].input.channelName),
          (name) => `created Slack channel ${name}`,
          'created a Slack channel',
        )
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

const setChannelTopicInput = z.object({ channel, topic: z.string() });

export const setChannelTopic = defineAction({
  slug: 'setChannelTopic',
  label: { en: 'Set channel topic' },
  summary: ({ calls }) => {
    if (calls.length > 1) return `set ${calls.length} Slack channel topics`;

    return quoted(
      channelName(calls[0].input.channel),
      (name) => `set the topic of Slack channel ${name}`,
      'set a Slack channel topic',
    );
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

const inviteUserToChannelInput = z.object({ channel, userId: user });

export const inviteUserToChannel = defineAction({
  slug: 'inviteUserToChannel',
  label: { en: 'Invite user to channel' },
  summary: ({ calls }) => {
    if (calls.length > 1) return `sent ${calls.length} Slack channel invites`;

    return quoted(
      channelName(calls[0].input.channel),
      (name) => `invited a user to Slack channel ${name}`,
      'invited a user to a Slack channel',
    );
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
