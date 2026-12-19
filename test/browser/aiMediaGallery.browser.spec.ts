import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, type Page, test } from '@playwright/test';

import { startStubChatModel, type StubChatModel } from '../__helpers/shared/StubChatModel';
import { composerInput, fillComposer } from './__helpers/composer';
import {
  assetsSlug,
  chatsSlug,
  imagePort,
  modelPort,
  notesSlug,
  videoPort,
} from './fixtures/ai-media/shared';

const dirname = path.dirname(fileURLToPath(import.meta.url));
const clip = readFileSync(path.join(dirname, 'fixtures', 'ai-media', 'clip.mp4'));
const clipURL = `data:video/mp4;base64,${clip.toString('base64')}`;

const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAADUlEQVR4nGNgaGAAIgADhwEBNuNewQAAAABJRU5ErkJggg==';

type Item = { collection: string; id: number | string; alt: string; pointer: string };

let chat: StubChatModel;
let images: Server;
let videos: Server;
let imageCalls = 0;
let videoStarts: string[] = [];

test.setTimeout(120_000);

test.beforeAll(async () => {
  chat = await startStubChatModel(modelPort);

  images = createServer((req, res) => {
    const chunks: Buffer[] = [];

    req.on('data', (chunk: Buffer) => chunks.push(chunk));

    req.on('end', () => {
      imageCalls++;
      const { n = 1 } = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { n?: number };

      res.writeHead(200, { 'content-type': 'application/json' });

      res.end(
        JSON.stringify({ created: 1, data: Array.from({ length: n }, () => ({ b64_json: PNG })) }),
      );
    });
  });

  videos = createServer((req, res) => {
    const chunks: Buffer[] = [];
    const send = (body: unknown) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };

    req.on('data', (chunk: Buffer) => chunks.push(chunk));

    req.on('end', () => {
      if (req.method === 'POST' && req.url === '/v1/videos/generations') {
        videoStarts.push(Buffer.concat(chunks).toString('utf8'));

        return send({ request_id: `request-${videoStarts.length}` });
      }

      return send({ status: 'done', video: { url: clipURL, duration: 1 } });
    });
  });

  images.listen(imagePort, '127.0.0.1');
  videos.listen(videoPort, '127.0.0.1');
  await Promise.all([once(images, 'listening'), once(videos, 'listening')]);
});

test.beforeEach(async ({ page }) => {
  chat.reset();
  imageCalls = 0;
  videoStarts = [];
  expect((await page.request.post('/api/browser/reset')).ok()).toBe(true);
});

test.afterAll(async () => {
  await chat.close();
  await new Promise<void>((resolve) => images.close(() => resolve()));
  await new Promise<void>((resolve) => videos.close(() => resolve()));
});

async function send(page: Page, text: string, reply: string) {
  await fillComposer(page, text);
  await composerInput(page).press('Enter');
  await expect(page.getByText(reply)).toBeVisible({ timeout: 30_000 });
}

async function twoCandidates(page: Page): Promise<Item[]> {
  chat.respond(
    {
      toolCalls: [
        {
          id: 'call-images',
          name: 'generate_image',
          input: {
            prompt: 'A wide photo of a frog, space on the left for a headline',
            alt: 'A frog on a leaf',
            n: 2,
            aspectRatio: '2:1',
          },
        },
      ],
    },
    { text: 'Here are two.' },
  );

  await send(page, 'Make two wide photos with space on the left for my headline', 'Here are two.');
  expect(imageCalls).toBe(1);

  const response = await page.request.get(`/api/${assetsSlug}?sort=id&depth=0&limit=0`);
  const { docs } = (await response.json()) as { docs: { id: number | string }[] };

  expect(docs).toHaveLength(2);

  return docs.map(({ id }, index) => ({
    collection: assetsSlug,
    id,
    alt: `A frog on a leaf, take ${index + 1}`,
    pointer: `asset:${id}`,
  }));
}

function askToPick(items: Item[], reply = 'Thanks, making the clip.') {
  chat.respond(
    {
      toolCalls: [
        {
          id: 'call-gallery',
          name: 'artifact_create',
          input: { kind: 'media-gallery', title: 'Headline photos', content: { items } },
        },
      ],
    },
    {
      toolCalls: [
        {
          id: 'call-choose',
          name: 'choose_media',
          input: { question: 'Which photo goes on the post?', items },
        },
      ],
    },
    {
      toolCalls: [
        {
          id: 'call-video',
          name: 'generate_video',
          input: {
            prompt: 'The frog jumps off the leaf',
            alt: 'A frog jumping',
            references: [{ collection: items[1].collection, id: items[1].id }],
          },
        },
      ],
    },
    { text: reply },
  );
}

async function openGallery(page: Page) {
  const gallery = page.locator('.fb-media-gallery');

  await expect(async () => {
    if (!(await gallery.isVisible())) {
      await page
        .getByRole('button', { name: 'Open Created Headline photos' })
        .click({ timeout: 1000 });
    }

    await expect(gallery).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 15_000 });
}

async function shoot(page: Page, name: string) {
  for (const theme of ['light', 'dark'] as const) {
    await page.evaluate(
      (value) => document.documentElement.setAttribute('data-theme', value),
      theme,
    );

    for (const width of [1280, 375]) {
      await page.setViewportSize({ width, height: 800 });
      await page.screenshot({ path: test.info().outputPath(`${name}-${width}-${theme}.png`) });
    }
  }

  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
  await page.setViewportSize({ width: 1280, height: 720 });
}

function choiceSent(): unknown {
  for (const request of chat.requests) {
    for (const message of request.messages) {
      if (message.role === 'tool' && message.tool_call_id === 'call-choose') {
        return JSON.parse(String(message.content)) as unknown;
      }
    }
  }

  return undefined;
}

test('compares two candidates beside the chat, survives a reload, takes the second and reuses it for a clip without paying for it again', async ({
  page,
}) => {
  await page.goto(`/collections/${chatsSlug}/create`);
  await expect(composerInput(page)).toBeVisible();

  const items = await twoCandidates(page);

  askToPick(items);
  await fillComposer(page, 'Let me pick one.');
  await composerInput(page).press('Enter');

  const gallery = page.locator('.fb-media-gallery');
  const choice = page.locator('.fb-choose-media[data-state="asking"]');

  await expect(choice).toBeVisible({ timeout: 30_000 });
  await openGallery(page);
  await expect(choice.getByRole('heading')).toHaveText('Which photo goes on the post?');
  await expect(choice.getByRole('button', { name: /^Use option/ })).toHaveCount(2);
  await expect(gallery.getByRole('button', { name: 'Use option 1' })).toBeVisible();
  await gallery.getByRole('button', { name: 'Compare' }).click();
  await expect(gallery.locator('.fb-media-gallery__tile')).toHaveCount(2);
  await expect(gallery.locator('img').first()).toHaveJSProperty('complete', true);
  await shoot(page, 'gallery-compare');

  await page.reload();

  await expect(choice).toBeVisible({ timeout: 30_000 });
  expect(choiceSent()).toBeUndefined();
  await openGallery(page);
  await gallery.getByRole('button', { name: 'Show option 2' }).click();
  await gallery.getByRole('button', { name: 'Use option 2' }).click();

  await expect(page.getByText('Thanks, making the clip.')).toBeVisible({ timeout: 30_000 });
  expect(choiceSent()).toEqual({ collection: assetsSlug, id: items[1].id });

  const chosen = page.locator('.fb-choose-media[data-state="chosen"]');

  await expect(chosen.getByRole('heading')).toHaveText('Chose option 2');
  await chosen.scrollIntoViewIfNeeded();
  await shoot(page, 'chosen');
  await expect(page.getByRole('button', { name: /^Use (this|option)/ })).toHaveCount(0);

  expect(imageCalls).toBe(1);
  expect(videoStarts).toHaveLength(1);
  expect(videoStarts[0]).toContain('image');
});

test('with an unsaved editor open, the gallery leaves the panel alone, and Use this on the card answers', async ({
  page,
}) => {
  const created = await page.request.post(`/api/${notesSlug}`, { data: { title: 'Launch' } });
  const note = ((await created.json()) as { doc: { id: number | string } }).doc;

  await page.goto(`/collections/${chatsSlug}/create?panel=record:${notesSlug}/${note.id}`);
  await expect(composerInput(page)).toBeVisible();

  const editor = page.locator('.fb-record-panel--embedded');
  const title = editor.locator('input[name="title"]');

  await expect(title).toHaveValue('Launch');

  const items = await twoCandidates(page);

  await title.fill('Launch post, unsaved');
  askToPick(items, 'Using the second one.');
  await fillComposer(page, 'Let me pick one.');
  await composerInput(page).press('Enter');

  const choice = page.locator('.fb-choose-media[data-state="asking"]');

  await expect(choice).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('.fb-media-gallery')).toHaveCount(0);
  await expect(title).toHaveValue('Launch post, unsaved');
  await shoot(page, 'choose-card');

  await choice.getByRole('button', { name: 'Use option 2' }).click();
  await expect(page.getByText('Using the second one.')).toBeVisible({ timeout: 30_000 });

  expect(choiceSent()).toEqual({ collection: assetsSlug, id: items[1].id });
  await expect(title).toHaveValue('Launch post, unsaved');
  expect(imageCalls).toBe(1);
});
