import { createPieceFile, filesCollectionSlug, quoted } from 'frogbot/pieces';
import { z } from 'zod';

import { type SlackClient, slackResponse, type SlackToken, slackValue } from './client.js';
import { defineAction } from './define.js';
import { channel } from './fields.js';
import { loadSlackFile, slackFile } from './files.js';
import { channelOptions } from './options.js';

export async function upload({
  client,
  file,
  channelId,
  title,
  initialComment,
  threadTimestamp,
  token = 'bot',
  signal,
}: {
  client: SlackClient;
  file: { data: Blob; name: string };
  channelId?: string;
  title?: string;
  initialComment?: string;
  threadTimestamp?: string;
  token?: SlackToken;
  signal?: AbortSignal;
}) {
  const created = await client.request(
    'files.getUploadURLExternal',
    { filename: file.name, length: file.data.size },
    token,
  );

  const uploadUrl =
    typeof created.upload_url === 'string' ? new URL(created.upload_url) : undefined;

  const fileId = typeof created.file_id === 'string' ? created.file_id : undefined;

  if (
    !uploadUrl ||
    !fileId ||
    uploadUrl.protocol !== 'https:' ||
    uploadUrl.username ||
    uploadUrl.password
  ) {
    throw new Error('Slack returned an invalid file upload target.');
  }

  if (uploadUrl.hostname !== 'files.slack.com' && !uploadUrl.hostname.endsWith('.slack.com')) {
    throw new Error('Slack returned an untrusted file upload target.');
  }

  const response = await fetch(uploadUrl, {
    method: 'POST',
    body: file.data,
    redirect: 'error',
    signal,
  });

  if (!response.ok) throw new Error(`Slack file upload failed (${response.status}).`);

  return client.request(
    'files.completeUploadExternal',
    {
      files: [{ id: fileId, title }],
      channel_id: channelId,
      initial_comment: initialComment,
      thread_ts: threadTimestamp,
    },
    token,
  );
}

const uploadFileInput = z.object({
  file: slackFile,
  title: z.string().optional(),
  filename: z.string().optional(),
  channel: channel.optional(),
});

export const uploadFile = defineAction({
  slug: 'uploadFile',
  label: { en: 'Upload file' },
  summary: ({ calls }) => {
    if (calls.length > 1) return `uploaded ${calls.length} files to Slack`;

    const { title, filename, file } = calls[0].input;
    const name = [title, filename, file.name].find((value) => value?.trim());

    return quoted(name, (name) => `uploaded ${name} to Slack`, 'uploaded a file to Slack');
  },
  description: 'Upload a file, optionally sharing it to a channel.',
  input: uploadFileInput,
  output: slackResponse,
  idempotent: false,
  options: { channel: channelOptions },
  async run({ client, input, req, overrideAccess }) {
    const loaded = await loadSlackFile(
      req,
      { ...input.file, name: input.filename ?? input.file.name },
      overrideAccess,
    );

    return upload({
      client,
      file: loaded,
      channelId: input.channel,
      title: input.title,
      signal: req.signal,
    });
  },
});

const getFileInput = z.object({ fileId: z.string().min(1) });

export const getFile = defineAction({
  slug: 'getFile',
  label: { en: 'Get file' },
  summary: ({ calls }) =>
    calls.length === 1 ? 'got a Slack file' : `got ${calls.length} Slack files`,
  description: 'Get Slack file metadata and safely download its contents.',
  input: getFileInput,
  output: slackValue,
  idempotent: true,
  async run({ client, input, req, overrideAccess }) {
    const response = await client.request('files.info', { file: input.fileId });
    const file = response.file;

    if (
      !file ||
      typeof file !== 'object' ||
      !('url_private_download' in file) ||
      typeof file.url_private_download !== 'string'
    ) {
      throw new Error('Slack file has no download URL.');
    }

    const url = new URL(file.url_private_download);

    if (
      url.protocol !== 'https:' ||
      url.hostname !== 'files.slack.com' ||
      url.username ||
      url.password
    ) {
      throw new Error('Slack file download URL is untrusted.');
    }

    const downloaded = await fetch(url, {
      headers: { authorization: `Bearer ${client.token()}` },
      redirect: 'error',
      signal: req.signal,
    });

    if (!downloaded.ok) throw new Error(`Slack file download failed (${downloaded.status}).`);

    const data = Buffer.from(await downloaded.arrayBuffer());
    const name =
      'name' in file && typeof file.name === 'string' ? file.name : `slack-${input.fileId}`;

    const mimeType =
      downloaded.headers.get('content-type')?.split(';')[0] || 'application/octet-stream';

    filesCollectionSlug(req, 'Slack');

    req.signal?.throwIfAborted();

    const saved = await createPieceFile(req, 'Slack', {
      file: { data, name, mimetype: mimeType, size: data.length },
      req,
      overrideAccess,
    });

    return {
      ...file,
      data: {
        id: saved.id,
        name,
        mimeType,
        size: data.length,
        url: typeof saved.url === 'string' ? saved.url : undefined,
      },
    };
  },
});
