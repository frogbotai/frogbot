import type { PieceOption } from 'frogbot/pieces';

import type { SlackClient } from './client.js';

function text(value: unknown) {
  return typeof value === 'string' ? value : '';
}

export async function channelOptions({ client }: { client: SlackClient }) {
  const channels = await client.paginate({
    path: 'conversations.list',
    body: { types: 'public_channel,private_channel', exclude_archived: true, limit: 1000 },
    item: 'channels',
    limit: 2000,
  });

  return channels.flatMap((channel): PieceOption[] => {
    const value = text(channel.id);
    const label = text(channel.name);

    return value && label ? [{ label, value }] : [];
  });
}

export async function userOptions({ client }: { client: SlackClient }) {
  const users = await client.paginate({
    path: 'users.list',
    item: 'members',
    body: { limit: 1000 },
  });

  return users.flatMap((user): PieceOption[] => {
    if (user.deleted === true) return [];

    const value = text(user.id);
    const label = text(user.name);

    return value && label ? [{ label, value }] : [];
  });
}
