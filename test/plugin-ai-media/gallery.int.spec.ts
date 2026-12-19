import { once } from 'node:events';
import fs from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  type GenerateImageResult,
  type GenerateVideoResult,
  type MediaFile,
  mediaGallery,
  type VideoJob,
} from '@frogbotai/plugin-ai-media';
import type { ClientTool, GetVideoStatusResult } from 'frogbot';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed/index.js';
import type { User } from './frogbot-types.js';
import { imagePort, mediaSlug } from './shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAADUlEQVR4nGNgaGAAIgADhwEBNuNewQAAAABJRU5ErkJggg==',
  'base64',
);

const done: GetVideoStatusResult = {
  status: 'completed',
  videos: [{ uint8Array: new Uint8Array(Buffer.from('a clip')), mediaType: 'video/mp4' }],
  warnings: [],
};

type Agent = 'designer' | 'studio';

describe('ai media plugin: gallery and choice', () => {
  let booted: BootedFrogBot;
  const users: Record<string, User> = {};
  const images: number[] = [];
  let provider: Server;
  const starts: Parameters<BootedFrogBot['frogbot']['startVideo']>[0][] = [];

  beforeAll(async () => {
    provider = createServer((req, res) => {
      const chunks: Buffer[] = [];

      req.on('data', (chunk: Buffer) => chunks.push(chunk));

      req.on('end', () => {
        const { n = 1 } = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { n?: number };

        images.push(n);
        res.writeHead(200, { 'content-type': 'application/json' });

        res.end(
          JSON.stringify({
            created: 1,
            data: Array.from({ length: n }, () => ({ b64_json: PNG.toString('base64') })),
          }),
        );
      });
    });

    provider.listen(imagePort, '127.0.0.1');
    await once(provider, 'listening');
    booted = await bootFrogBot(dirname);

    booted.frogbot.startVideo = (opts) => {
      starts.push(opts);

      return Promise.resolve({ operation: { id: `op-${starts.length}` }, warnings: [] });
    };

    booted.frogbot.getVideoStatus = () => Promise.resolve(done);
  });

  afterAll(async () => {
    await booted.shutdown();
    await new Promise<void>((resolve) => provider.close(() => resolve()));

    for (const slug of ['frogbot-chat-assets', mediaSlug]) {
      await fs.rm(path.resolve('files', slug), { recursive: true, force: true });
    }
  });

  beforeEach(async () => {
    images.length = 0;
    starts.length = 0;
    await clearAndSeed(booted.frogbot, 'empty');

    for (const name of ['ana', 'sam']) {
      users[name] = await booted.frogbot.create({
        collection: 'users',
        data: { email: `${name}@frogbot.local`, password: `${name}-password`, name },
        overrideAccess: true,
      });
    }
  });

  function tool(agent: Agent, slug: string) {
    const found = booted.frogbot.config.agents
      ?.find((entry) => entry.slug === agent)
      ?.tools?.find((entry) => 'slug' in entry && entry.slug === slug);

    if (!found) throw new Error(`${slug} is missing.`);

    return found;
  }

  async function call<T>(
    agent: Agent,
    slug: string,
    as: string,
    input: Record<string, unknown>,
    chatId: number | string,
  ): Promise<T> {
    const found = tool(agent, slug);
    if (!('execute' in found) || !found.execute) throw new Error(`${slug} runs in the browser.`);

    const req = await booted.frogbot.createRequest({
      user: { ...users[as], collection: 'users' },
    });

    return (await found.execute(input, {
      req,
      agent: { slug: agent, runId: 'run-1', chatId },
      overrideAccess: false,
    })) as T;
  }

  async function createChat(as: string, agent: Agent): Promise<number | string> {
    const chat = await booted.frogbot.create({
      collection: 'chats',
      data: { user: users[as].id, agent },
      overrideAccess: true,
    });

    return chat.id;
  }

  const items = (files: MediaFile[]) =>
    files.map(({ collection, id, alt, pointer }) => ({
      collection,
      id,
      alt,
      ...(pointer ? { pointer } : {}),
    }));

  it('gives an agent with the gallery the choose_media client tool', () => {
    const found = tool('studio', 'choose_media');

    expect(mediaGallery.tools).toEqual([found]);
    expect('execute' in found && found.execute).toBeFalsy();
  });

  it('makes two candidates, keeps the gallery, takes the second and reuses it for a clip without paying for it again', async () => {
    const chatId = await createChat('ana', 'studio');
    const made = await call<GenerateImageResult>(
      'studio',
      'generate_image',
      'ana',
      { prompt: 'Two wide frog photos', alt: 'A frog on a leaf', n: 2, aspectRatio: '16:9' },
      chatId,
    );

    expect(made.files).toHaveLength(2);
    expect(images).toHaveLength(1);

    const created = await call<{ id: number | string }>(
      'studio',
      'artifact_create',
      'ana',
      { kind: 'media-gallery', title: 'Frog photos', content: { items: items(made.files) } },
      chatId,
    );

    const reread = await call<{ content: { items: unknown[] } }>(
      'studio',
      'artifact_read',
      'ana',
      { id: created.id },
      chatId,
    );

    expect(reread.content.items).toEqual(items(made.files));
    expect(JSON.stringify(reread)).not.toContain(PNG.toString('base64').slice(0, 24));

    const second = made.files[1];
    const offered = { items: items(made.files) };
    const check = (tool('studio', 'choose_media') as ClientTool).client.validate!;
    const req = await booted.frogbot.createRequest({ user: { ...users.ana, collection: 'users' } });
    const validate = (args: { input: unknown; output: unknown }) => check({ req, ...args });

    expect(validate({ input: offered, output: { collection: mediaSlug, id: second.id } })).toBe(
      true,
    );
    expect(
      validate({ input: offered, output: { collection: mediaSlug, id: String(second.id) } }),
    ).toBe(true);
    expect(validate({ input: offered, output: { collection: mediaSlug, id: 'other' } })).toBe(
      'Choose one of the files offered.',
    );
    expect(validate({ input: offered, output: { collection: 'users', id: second.id } })).toBe(
      'Choose one of the files offered.',
    );

    const started = await call<GenerateVideoResult>(
      'studio',
      'generate_video',
      'ana',
      {
        prompt: 'The frog jumps',
        alt: 'A frog jumping',
        references: [{ collection: mediaSlug, id: second.id }],
      },
      chatId,
    );

    let job: VideoJob | undefined;

    await vi.waitFor(
      async () => {
        job = await call<VideoJob>(
          'studio',
          'video_status',
          'ana',
          { jobId: started.jobId },
          chatId,
        );

        expect(job.status).toBe('done');
      },
      { timeout: 20_000, interval: 100 },
    );

    expect(images).toHaveLength(1);
    expect(starts).toHaveLength(1);

    const [reference] = starts[0].inputReferences ?? [];

    expect(starts[0].inputReferences).toHaveLength(1);
    expect(reference).toMatchObject({ mediaType: 'image/png' });
    expect(Buffer.from((reference as { data: Uint8Array }).data).equals(PNG)).toBe(true);
    expect(job?.file).toMatchObject({ collection: mediaSlug, alt: 'A frog jumping' });
  });

  it('keeps both candidates from a second person, who can neither open nor reuse them, with zero provider calls', async () => {
    const anaChat = await createChat('ana', 'studio');
    const samChat = await createChat('sam', 'studio');
    const made = await call<GenerateImageResult>(
      'studio',
      'generate_image',
      'ana',
      { prompt: 'Two wide frog photos', alt: 'A frog on a leaf', n: 2 },
      anaChat,
    );

    images.length = 0;
    const req = await booted.frogbot.createRequest({ user: { ...users.sam, collection: 'users' } });

    for (const file of made.files) {
      await expect(
        booted.frogbot.findByID({
          collection: mediaSlug,
          id: file.id,
          depth: 0,
          req,
          overrideAccess: false,
        }),
      ).rejects.toThrow();

      const reference = [{ collection: mediaSlug, id: file.id }];

      await expect(
        call(
          'studio',
          'generate_video',
          'sam',
          { prompt: 'The frog jumps', alt: 'A frog', references: reference },
          samChat,
        ),
      ).rejects.toThrow();

      await expect(
        call(
          'studio',
          'generate_image',
          'sam',
          { prompt: 'Darker', alt: 'A frog', references: reference },
          samChat,
        ),
      ).rejects.toThrow();
    }

    expect(images).toHaveLength(0);
    expect(starts).toHaveLength(0);
  });

  it('keeps chat files a gallery in another chat names when their own chat is deleted', async () => {
    const first = await createChat('ana', 'designer');
    const second = await createChat('ana', 'designer');
    const made = await call<GenerateImageResult>(
      'designer',
      'generate_image',
      'ana',
      { prompt: 'Two frogs', alt: 'A frog', n: 2 },
      first,
    );

    expect(mediaGallery.instructions).toContain('`pointer`');

    await call(
      'designer',
      'artifact_create',
      'ana',
      { kind: 'media-gallery', title: 'Frogs', content: { items: items(made.files) } },
      second,
    );

    await booted.frogbot.delete({ collection: 'chats', id: first, overrideAccess: true });

    const left = await booted.frogbot.find({
      collection: 'frogbot-chat-assets',
      where: { id: { in: made.files.map((file) => file.id) } },
      depth: 0,
      overrideAccess: true,
    });

    expect(left.docs.map((doc) => String(doc.chat))).toEqual([String(second), String(second)]);
  });
});
