import { quoted } from 'frogbot/pieces';
import { z } from 'zod';

import { type SlackClient, slackResponse, slackValue, slackValues } from './client.js';
import { defineAction } from './define.js';
import { tagged } from './fields.js';

const emailInput = z.object({ email: z.email() });

export const findUserByEmail = defineAction({
  slug: 'findUserByEmail',
  label: { en: 'Find user by email' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          calls[0].input.email,
          (email) => `looked up Slack user ${email}`,
          'looked up a Slack user',
        )
      : `looked up ${calls.length} Slack users`,
  description: 'Find a Slack user by exact email address.',
  input: emailInput,
  output: slackResponse,
  idempotent: true,
  async run({ client, input }) {
    return client.request('users.lookupByEmail', input);
  },
});

const handleInput = z.object({ handle: z.string().min(1) });

export const findUserByHandle = defineAction({
  slug: 'findUserByHandle',
  label: { en: 'Find user by handle' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          tagged('@', calls[0].input.handle),
          (handle) => `looked up Slack user ${handle}`,
          'looked up a Slack user',
        )
      : `looked up ${calls.length} Slack users`,
  description: 'Find a Slack user by display-name handle.',
  input: handleInput,
  output: slackValue,
  idempotent: true,
  async run({ client, input }) {
    const handle = input.handle.replace(/^@/, '');
    const members = await client.paginate({
      path: 'users.list',
      item: 'members',
      body: { limit: 1000 },
    });

    const found = members.find((member) => {
      if (!member || typeof member !== 'object' || !('profile' in member)) return false;

      const profile = member.profile;

      return (
        profile &&
        typeof profile === 'object' &&
        'display_name' in profile &&
        profile.display_name === handle
      );
    });

    if (!found || typeof found !== 'object') {
      throw new Error(`Could not find user with handle @${handle}`);
    }

    return found;
  },
});

const findUserByIdInput = z.object({ id: z.string().min(1) });

export const findUserById = defineAction({
  slug: 'findUserById',
  label: { en: 'Find user by ID' },
  summary: ({ calls }) =>
    calls.length === 1 ? 'looked up a Slack user' : `looked up ${calls.length} Slack users`,
  description: 'Find a Slack user profile by ID.',
  input: findUserByIdInput,
  output: slackResponse,
  idempotent: true,
  async run({ client, input }) {
    return client.request('users.profile.get', { user: input.id });
  },
});

const listUsersInput = z.object({
  includeBots: z.boolean().default(false),
  includeDisabled: z.boolean().default(false),
});

export const listUsers = defineAction({
  slug: 'listUsers',
  label: { en: 'List users' },
  summary: ({ calls }) =>
    calls.length === 1 ? 'listed Slack users' : `listed Slack users ${calls.length} times`,
  description: 'List all users in the workspace.',
  input: listUsersInput,
  output: slackValues,
  idempotent: true,
  async run({ client, input }) {
    const members = await client.paginate({
      path: 'users.list',
      item: 'members',
      body: { limit: 1000 },
    });

    return members.filter((member) => {
      if (!member || typeof member !== 'object') return false;
      if (!input.includeBots && 'is_bot' in member && member.is_bot === true) return false;
      if (!input.includeDisabled && 'deleted' in member && member.deleted === true) return false;

      return true;
    });
  },
});

const updateProfileInput = z.object({
  firstName: z.string().optional(),
  lastName: z.string().optional(),
  email: z.email().optional(),
  userId: z.string().optional(),
});

export const updateProfile = defineAction({
  slug: 'updateProfile',
  label: { en: 'Update profile' },
  summary: ({ calls }) =>
    calls.length === 1 ? 'updated a Slack profile' : `updated ${calls.length} Slack profiles`,
  description: 'Update a Slack user profile.',
  input: updateProfileInput,
  output: slackResponse,
  idempotent: true,
  async run({ client, input }) {
    return client.request(
      'users.profile.set',
      {
        profile: { first_name: input.firstName, last_name: input.lastName, email: input.email },
        user: input.userId,
      },
      'user',
    );
  },
});

const setUserStatusInput = z.object({
  text: z.string().max(100),
  emoji: z.string().optional(),
  expiration: z.number().int().optional(),
});

export const setUserStatus = defineAction({
  slug: 'setUserStatus',
  label: { en: 'Set user status' },
  summary: ({ calls }) =>
    calls.length === 1 ? 'set a Slack status' : `set Slack status ${calls.length} times`,
  description: 'Set the authenticated user custom status.',
  input: setUserStatusInput,
  output: slackResponse,
  idempotent: true,
  async run({ client, input }) {
    return client.request(
      'users.profile.set',
      {
        profile: {
          status_text: input.text,
          status_emoji: input.emoji,
          status_expiration: input.expiration,
        },
      },
      'user',
    );
  },
});

export const getUserGroupByHandle = defineAction({
  slug: 'getUserGroupByHandle',
  label: { en: 'Get user group' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          tagged('@', calls[0].input.handle),
          (handle) => `got Slack user group ${handle}`,
          'got a Slack user group',
        )
      : `got ${calls.length} Slack user groups`,
  description: 'Get a Slack user group by handle.',
  input: handleInput,
  output: slackValue,
  idempotent: true,
  async run({ client, input }) {
    return findUserGroup(client, input.handle);
  },
});

async function findUserGroup(client: SlackClient, value: string) {
  const handle = value.replace(/^@/, '').toLowerCase();
  const response = await client.request('usergroups.list');
  const groups = Array.isArray(response.usergroups) ? response.usergroups : [];
  const found = groups.find(
    (group) =>
      group &&
      typeof group === 'object' &&
      'handle' in group &&
      String(group.handle).toLowerCase() === handle,
  );

  if (!found || typeof found !== 'object') {
    throw new Error(`User group with handle '@${handle}' not found.`);
  }

  return found;
}

const updateUserGroupMembersInput = handleInput.extend({
  userIds: z.array(z.string()).optional(),
  appendUsers: z.boolean().default(true),
});

export const updateUserGroupMembers = defineAction({
  slug: 'updateUserGroupMembers',
  label: { en: 'Update user group members' },
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(
          tagged('@', calls[0].input.handle),
          (handle) => `updated members of Slack user group ${handle}`,
          'updated members of a Slack user group',
        )
      : `updated ${calls.length} Slack user groups`,
  description: 'Replace or append members in a Slack user group.',
  input: updateUserGroupMembersInput,
  output: slackResponse,
  idempotent: false,
  async run({ client, input }) {
    const group = await findUserGroup(client, input.handle);
    const id = 'id' in group ? String(group.id) : '';
    const existing =
      input.appendUsers && 'users' in group && Array.isArray(group.users)
        ? group.users.map(String)
        : [];

    const users = [...new Set([...existing, ...(input.userIds ?? []).filter(Boolean)])].join(', ');

    return client.request('usergroups.users.update', { usergroup: id, users }, 'user');
  },
});
