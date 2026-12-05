import type { FrogBotRequest } from 'frogbot';
import { filesCollectionSlug, findPieceFile, type PieceRunArgs } from 'frogbot/pieces';
import { z } from 'zod';

import type { FrontClient, FrontResponse } from './client.js';

export const objectOutput = z.record(z.string(), z.unknown());
export const listOutput = z.array(objectOutput);
export const successOutput = z.object({ success: z.literal(true), message: z.string() });
export const id = (label: string) => z.string().min(1).meta({ label });
export const handleSource = z.enum([
  'email',
  'phone',
  'twitter',
  'facebook',
  'intercom',
  'front_chat',
  'custom',
]);

const fileReference = z.object({
  fileId: z.union([z.string().min(1), z.number()]),
  name: z.string().min(1).optional(),
});

type ActionInput = Record<string, unknown>;

type MessageInput = ActionInput & {
  attachments?: z.output<typeof fileReference>[];
};

export function compact(input: ActionInput, omitted: string[] = []) {
  return Object.fromEntries(
    Object.entries(input).filter(
      ([key, value]) => !omitted.includes(key) && value !== undefined && value !== '',
    ),
  );
}

export function isRecord(value: unknown): value is ActionInput {
  return objectOutput.safeParse(value).success;
}

export function success(message: string) {
  return { success: true as const, message };
}

export function query(values: ActionInput) {
  const params = new URLSearchParams();

  Object.entries(values).forEach(([key, value]) => {
    if (value !== undefined && value !== '') params.set(key, String(value));
  });

  const encoded = params.toString();

  return encoded ? `?${encoded}` : '';
}

async function loadAttachments(
  req: FrogBotRequest,
  attachments: z.output<typeof fileReference>[],
  overrideAccess: boolean,
) {
  filesCollectionSlug(req, 'Front');

  return Promise.all(
    attachments.map(async (attachment) => {
      const doc = await findPieceFile(req, 'Front', {
        id: attachment.fileId,
        depth: 0,
        req,
        overrideAccess,
      });

      if (typeof doc.url !== 'string') {
        throw new Error('[frogbot] Front attachment is unavailable.');
      }

      const config = await req.frogbot.config._internal.payloadConfig;
      const origin = new URL(config.serverURL || req.url || '');
      const url = new URL(doc.url, origin);
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
        throw new Error('[frogbot] Front attachment URL is invalid.');
      }

      const headers = new Headers();
      if (url.origin === origin.origin) {
        for (const name of ['authorization', 'cookie']) {
          const value = req.headers.get(name);
          if (value) headers.set(name, value);
        }
      }

      const response = await fetch(url, { headers, redirect: 'error', signal: req.signal });
      if (!response.ok) {
        throw new Error(`[frogbot] Front attachment is unavailable (${response.status}).`);
      }

      return {
        blob: await response.blob(),
        name:
          attachment.name ??
          (typeof doc.filename === 'string' ? doc.filename : `attachment-${attachment.fileId}`),
      };
    }),
  );
}

export async function sendMessageBody({
  client,
  method = 'POST',
  path,
  input,
  req,
  overrideAccess,
}: PieceRunArgs<MessageInput, object, FrontClient> & { method?: string; path: string }) {
  const attachments = input.attachments ?? [];
  const fields = compact(input, [
    'attachments',
    'conversationId',
    'channelId',
    'authorId',
    'signatureId',
    'shouldAddDefaultSignature',
    'tagIds',
  ]);

  if (attachments.length === 0) return client.request(method, path, fields);

  const files = await loadAttachments(req, attachments, overrideAccess);
  const form = new FormData();

  const append = (name: string, value: unknown) => {
    if (Array.isArray(value)) {
      value.forEach((entry, index) => append(`${name}[${index}]`, entry));
    } else if (value && typeof value === 'object') {
      Object.entries(value).forEach(([key, entry]) => append(`${name}[${key}]`, entry));
    } else if (value !== undefined && value !== '') {
      form.append(name, String(value));
    }
  };

  Object.entries(fields).forEach(([name, value]) => append(name, value));
  files.forEach(({ blob, name }, index) => form.append(`attachments[${index}]`, blob, name));

  return client.request(method, path, form);
}

export const conversations = async ({ client }: { client: FrontClient }) =>
  choices(await client.request('GET', '/conversations'), 'subject');

export const contacts = async ({ client }: { client: FrontClient }) =>
  choices(await client.request('GET', '/contacts?limit=50'), 'name');

export const tags = async ({ client }: { client: FrontClient }) =>
  choices(await client.request('GET', '/tags?limit=50'), 'name');

export const teammates = async ({ client }: { client: FrontClient }) =>
  choices(await client.request('GET', '/teammates?limit=50'), 'username');

export const channels = async ({ client }: { client: FrontClient }) =>
  choices(await client.request('GET', '/channels'), 'name');

export const accounts = async ({ client }: { client: FrontClient }) =>
  choices(await client.request('GET', '/accounts'), 'name');

export const links = async ({ client }: { client: FrontClient }) =>
  choices(await client.request('GET', '/links'), 'name');

function choices(response: FrontResponse, labelKey: string) {
  const results = Array.isArray(response._results) ? response._results : [];

  return results.flatMap((entry) => {
    if (!entry || typeof entry !== 'object' || !('id' in entry) || typeof entry.id !== 'string') {
      return [];
    }

    const label =
      labelKey in entry && typeof entry[labelKey] === 'string' ? entry[labelKey] : entry.id;

    return [{ label, value: entry.id }];
  });
}

export const messageFields = {
  to: z.array(z.string()).optional(),
  cc: z.array(z.string()).optional(),
  bcc: z.array(z.string()).optional(),
  subject: z.string().optional(),
  body: z.string().min(1),
  attachments: z.array(fileReference).optional(),
};
