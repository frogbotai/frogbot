import { once } from 'node:events';
import fs from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { imageTools, type MediaFile } from '@frogbotai/plugin-ai-media';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed/index.js';
import type { User } from './frogbot-types.js';
import { creditedSlug, imagePort, mediaSlug, noMediaName, pdfSlug } from './shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAADUlEQVR4nGNgaGAAIgADhwEBNuNewQAAAABJRU5ErkJggg==';

type Call = { path: string; body: string };

type Result = { files: MediaFile[]; warnings?: unknown[] };

describe('ai media plugin: images', () => {
  let booted: BootedFrogBot;
  let provider: Server;
  const calls: Call[] = [];
  let failing = false;
  const users: Record<string, User> = {};

  beforeAll(async () => {
    provider = createServer((req, res) => {
      const chunks: Buffer[] = [];

      req.on('data', (chunk: Buffer) => chunks.push(chunk));

      req.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf8');
        calls.push({ path: req.url ?? '', body });

        if (failing) {
          res.writeHead(500, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ error: { message: 'The image service is down.' } }));

          return;
        }

        const n = req.url?.endsWith('/generations')
          ? (JSON.parse(body) as { n?: number }).n
          : Number(/name="n"\r\n\r\n(\d+)/.exec(body)?.[1]);

        res.writeHead(200, { 'content-type': 'application/json' });

        res.end(
          JSON.stringify({
            created: 1,
            data: Array.from({ length: n || 1 }, () => ({ b64_json: PNG })),
          }),
        );
      });
    });

    provider.listen(imagePort, '127.0.0.1');
    await once(provider, 'listening');
    booted = await bootFrogBot(dirname);
  });

  afterAll(async () => {
    await booted.shutdown();
    await new Promise<void>((resolve) => provider.close(() => resolve()));

    for (const slug of ['frogbot-chat-assets', mediaSlug]) {
      await fs.rm(path.resolve('files', slug), { recursive: true, force: true });
    }
  });

  beforeEach(async () => {
    calls.length = 0;
    failing = false;
    await clearAndSeed(booted.frogbot, 'empty');

    for (const name of ['ana', 'sam', noMediaName]) {
      users[name] = await booted.frogbot.create({
        collection: 'users',
        data: { email: `${name}@frogbot.local`, password: `${name}-password`, name },
        overrideAccess: true,
      });
    }
  });

  function chatConfig() {
    const config = booted.frogbot.config.chat;
    if (!config.enabled) throw new Error('Chat is off.');

    return config;
  }

  function tool(agent: 'designer' | 'filer') {
    const found = booted.frogbot.config.agents
      ?.find((entry) => entry.slug === agent)
      ?.tools?.find((entry) => 'slug' in entry && entry.slug === 'generate_image');

    if (!found || !('execute' in found) || !found.execute) {
      throw new Error('generate_image is missing.');
    }

    return found;
  }

  async function createChat(as: string): Promise<number | string> {
    const chat = await booted.frogbot.create({
      collection: 'chats',
      data: { user: users[as].id, agent: 'designer' },
      overrideAccess: true,
    });

    return chat.id;
  }

  type Found = ReturnType<typeof tool>;

  async function generate(
    agent: 'designer' | 'filer' | Found,
    as: string,
    input: Record<string, unknown>,
    chatId?: number | string,
    overrideAccess = false,
  ) {
    const found = typeof agent === 'string' ? tool(agent) : agent;
    const req = await booted.frogbot.createRequest({
      user: { ...users[as], collection: 'users' },
    });

    const ctx = {
      req,
      agent: { slug: 'designer', runId: 'run-1', ...(chatId === undefined ? {} : { chatId }) },
      overrideAccess,
    };

    const output: Result = await found.execute(input, ctx);
    const sources = await found.sources?.(output, ctx, input);

    return { output, sources };
  }

  it('refuses a model outside the list before calling the provider', async () => {
    const chatId = await createChat('ana');

    await expect(
      generate(
        'designer',
        'ana',
        { prompt: 'A frog', alt: 'A frog', model: 'test/other-image' },
        chatId,
      ),
    ).rejects.toThrow(
      'Model "test/other-image" isn\'t one this tool may use. Use one of: test/image.',
    );
    expect(calls).toHaveLength(0);
  });

  it('saves two candidates as private files of the chat, with no image bytes in the result', async () => {
    const chatId = await createChat('ana');
    const { output, sources } = await generate(
      'designer',
      'ana',
      { prompt: 'Two wide frog photos', alt: 'A frog on a leaf', n: 2, aspectRatio: '16:9' },
      chatId,
    );

    const assets = chatConfig().assetsSlug;

    expect(calls).toHaveLength(1);
    expect(JSON.parse(calls[0].body)).toMatchObject({ n: 2, prompt: 'Two wide frog photos' });
    expect(output.files).toEqual([
      expect.objectContaining({
        collection: assets,
        pointer: expect.stringMatching(/^asset:/),
        filename: 'a-frog-on-a-leaf-1.png',
        alt: 'A frog on a leaf',
      }),
      expect.objectContaining({ collection: assets, filename: 'a-frog-on-a-leaf-2.png' }),
    ]);
    expect(JSON.stringify(output)).not.toContain(PNG.slice(0, 24));
    expect(output.warnings).toEqual([expect.objectContaining({ feature: 'aspectRatio' })]);
    expect(sources).toEqual([]);

    const stored = await booted.frogbot.findByID({
      collection: 'frogbot-chat-assets',
      id: output.files[1].id,
      depth: 0,
      overrideAccess: true,
    });

    expect(stored).toMatchObject({ chat: chatId, owner: users.ana.id, mimeType: 'image/png' });
  });

  it('fails outside a chat when no destination is set, before calling the provider', async () => {
    await expect(generate('designer', 'ana', { prompt: 'A frog', alt: 'A frog' })).rejects.toThrow(
      'There is no chat to save the file in.',
    );
    expect(calls).toHaveLength(0);
  });

  it('saves to the destination collection with its data, through the upload path', async () => {
    const { output, sources } = await generate('filer', 'ana', {
      prompt: 'A frog',
      alt: 'A frog on a leaf',
    });

    const [file] = output.files;
    const doc = await booted.frogbot.findByID({
      collection: mediaSlug,
      id: file.id,
      depth: 0,
      overrideAccess: true,
    });

    expect(file).toEqual({
      id: doc.id,
      collection: mediaSlug,
      filename: 'a-frog-on-a-leaf.png',
      alt: 'A frog on a leaf',
      width: 2,
      height: 1,
    });
    expect(doc).toMatchObject({ owner: users.ana.id, alt: 'A frog on a leaf', width: 2 });
    expect(sources).toEqual([{ collection: mediaSlug, id: doc.id, title: 'A frog on a leaf' }]);
    expect(sources?.some((source) => 'open' in source)).toBe(false);
  });

  it('refuses a user who cannot create in the destination before calling the provider', async () => {
    await expect(
      generate('filer', noMediaName, { prompt: 'A frog', alt: 'A frog' }),
    ).rejects.toThrow(`You can't create files in "${mediaSlug}".`);
    expect(calls).toHaveLength(0);
  });

  it('reads references as the user: the owner can edit an image, another user gets nothing', async () => {
    const { output } = await generate('filer', 'ana', { prompt: 'A frog', alt: 'A frog' });
    const reference = { collection: mediaSlug, id: output.files[0].id };

    calls.length = 0;

    await expect(
      generate('filer', 'sam', {
        prompt: 'Make it blue',
        alt: 'A blue frog',
        references: [reference],
      }),
    ).rejects.toThrow(`Reference ${mediaSlug}/${reference.id} isn't a file you can read.`);
    expect(calls).toHaveLength(0);

    await expect(
      generate('filer', 'ana', {
        prompt: 'Make it blue',
        alt: 'A blue frog',
        references: [{ collection: mediaSlug, id: 999999 }],
      }),
    ).rejects.toThrow(`Reference ${mediaSlug}/999999 isn't a file you can read.`);
    expect(calls).toHaveLength(0);

    const edited = await generate('filer', 'ana', {
      prompt: 'Make it blue',
      alt: 'A blue frog',
      references: [reference],
    });

    expect(calls.map((call) => call.path)).toEqual(['/v1/images/edits']);
    expect(edited.output.files).toHaveLength(1);
  });

  it('sends a failed generation once: nothing retries by itself', async () => {
    failing = true;

    await expect(
      generate('designer', 'ana', { prompt: 'A frog', alt: 'A frog' }, await createChat('ana')),
    ).rejects.toThrow();
    expect(calls).toHaveLength(1);
  });

  it('keeps paid images the destination refuses as private files of the chat, and says so', async () => {
    const [refusing] = imageTools({
      models: ['test/image'],
      destination: { collection: mediaSlug, data: { owner: 999999 } },
    });

    const { output } = await generate(
      refusing as Found,
      'ana',
      { prompt: 'Two frogs', alt: 'A frog', n: 2 },
      await createChat('ana'),
    );

    expect(calls).toHaveLength(1);
    expect(output.files.map((file) => file.collection)).toEqual([
      'frogbot-chat-assets',
      'frogbot-chat-assets',
    ]);
    expect(output.warnings).toEqual([
      expect.stringContaining('Image 1 couldn’t be saved in "media"'.replace('’', "'")),
      expect.stringContaining('kept as a private file of the chat'),
    ]);
  });

  it('says a paid image could not be kept when there is no chat to keep it in', async () => {
    const [refusing] = imageTools({
      models: ['test/image'],
      destination: { collection: mediaSlug, data: { owner: 999999 } },
    });

    await expect(
      generate(refusing as Found, 'ana', { prompt: 'A frog', alt: 'A frog' }),
    ).rejects.toThrow("The image was generated but couldn't be saved.");
    expect(calls).toHaveLength(1);
  });

  it('refuses before paying when the destination takes no images or misses a required field', async () => {
    const [pdfs] = imageTools({ models: ['test/image'], destination: { collection: pdfSlug } });
    const [credited] = imageTools({
      models: ['test/image'],
      destination: { collection: creditedSlug },
    });

    await expect(
      generate(pdfs as Found, 'ana', { prompt: 'A frog', alt: 'A frog' }),
    ).rejects.toThrow(`"${pdfSlug}" doesn't take image files.`);
    await expect(
      generate(credited as Found, 'ana', { prompt: 'A frog', alt: 'A frog' }),
    ).rejects.toThrow(`A file in "${creditedSlug}" needs credit`);
    expect(calls).toHaveLength(0);
  });

  it('checks a reference’s access even in a run that skips access', async () => {
    const anas = await generate(
      'designer',
      'ana',
      { prompt: 'A frog', alt: 'A frog' },
      await createChat('ana'),
    );

    const [file] = anas.output.files;

    calls.length = 0;

    await expect(
      generate(
        'designer',
        'sam',
        { prompt: 'Make it blue', alt: 'A blue frog', references: [file] },
        await createChat('sam'),
        true,
      ),
    ).rejects.toThrow(`Reference ${file.collection}/${file.id} isn't a file you can read.`);
    expect(calls).toHaveLength(0);
  });

  it('takes an attached file as a reference by its pointer, for its owner only', async () => {
    const chat = await createChat('ana');
    const [file] = (await generate('designer', 'ana', { prompt: 'A frog', alt: 'A frog' }, chat))
      .output.files;

    expect(file.pointer).toBe(`asset:${file.id}`);

    calls.length = 0;

    await expect(
      generate(
        'designer',
        'sam',
        { prompt: 'Make it blue', alt: 'A blue frog', references: [{ pointer: file.pointer }] },
        await createChat('sam'),
      ),
    ).rejects.toThrow(`Reference ${file.pointer} isn't a file you can read.`);
    expect(calls).toHaveLength(0);

    const edited = await generate(
      'designer',
      'ana',
      { prompt: 'Make it blue', alt: 'A blue frog', references: [{ pointer: file.pointer }] },
      chat,
    );

    expect(calls.map((call) => call.path)).toEqual(['/v1/images/edits']);
    expect(edited.output.files).toHaveLength(1);
  });
});
