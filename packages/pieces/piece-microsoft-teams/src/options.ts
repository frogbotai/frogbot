import type { MicrosoftTeamsClient } from './client.js';
import { channel, chat, member } from './schemas.js';

type Args = {
  client: MicrosoftTeamsClient;
  input: Record<string, unknown>;
  signal?: AbortSignal;
};

export async function teams({ client, signal }: Args) {
  const items = await client.list('/me/joinedTeams', channel, { signal });

  return items.map((item) => ({ label: item.displayName, value: item.id }));
}

export async function channels({ client, input, signal }: Args) {
  if (!('teamId' in input) || typeof input.teamId !== 'string') return [];

  const items = await client.list(`/teams/${encodeURIComponent(input.teamId)}/channels`, channel, {
    signal,
  });

  return items.map((item) => ({ label: item.displayName, value: item.id }));
}

export async function members({ client, input, signal }: Args) {
  if (!('teamId' in input) || typeof input.teamId !== 'string') return [];

  const items = await client.list(`/teams/${encodeURIComponent(input.teamId)}/members`, member, {
    signal,
  });

  return items.map((item) => ({
    label: item.displayName ?? item.email ?? item.id,
    value: item.id,
  }));
}

export async function chats({ client, signal }: Args) {
  const items = await client.list('/chats', chat, {
    query: { $expand: 'members', $top: 50 },
    signal,
  });

  return items.map((item) => ({
    label:
      item.topic ??
      item.members
        ?.map((entry) => entry.displayName)
        .filter(Boolean)
        .join(', ') ??
      item.id,
    value: item.id,
  }));
}
