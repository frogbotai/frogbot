import { z } from 'zod';

import { slackResponse, slackValue } from './client.js';

export const channel = z.string().min(1).meta({ label: 'Channel' });
export const user = z.string().min(1).meta({ label: 'User' });
export const timestamp = z
  .string()
  .regex(/^(?:.*\/p\d{16}|\d+\.\d{6})$/, 'Invalid Slack timestamp.');
export const blocks = z.array(slackValue).default([]);
export const messageResult = slackResponse.extend({
  channel: z.string().optional(),
  ts: z.string().optional(),
});

export function normalizeTimestamp(value: string) {
  const link = value.match(/\/p(\d+)(\d{6})$/);

  return link ? `${link[1]}.${link[2]}` : value;
}

export function tagged(prefix: string, value: string) {
  const trimmed = value.trim();
  const bare = (trimmed.startsWith(prefix) ? trimmed.slice(prefix.length) : trimmed).trimStart();

  return bare && `${prefix}${bare}`;
}

export function channelName(value: string) {
  return /^[CGDUW][A-Z0-9]{8,}$/.test(value.trim()) ? undefined : tagged('#', value);
}
