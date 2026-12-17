import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, type Locator, type Page, test } from '@playwright/test';

import { startStubChatModel, type StubChatModel } from '../__helpers/shared/StubChatModel';
import { composerInput, fillComposer } from './__helpers/composer';
import { chatsSlug, modelPort, videoPort } from './fixtures/ai-media/shared';

const dirname = path.dirname(fileURLToPath(import.meta.url));
const clip = readFileSync(path.join(dirname, 'fixtures', 'ai-media', 'clip.mp4'));
const clipURL = `data:video/mp4;base64,${clip.toString('base64')}`;
const prompt = 'A frog jumps from a leaf into the pond, slow motion';

let chat: StubChatModel;
let videos: Server;
let starts = 0;
let ready = false;

test.setTimeout(120_000);

test.beforeAll(async () => {
  chat = await startStubChatModel(modelPort);

  videos = createServer((req, res) => {
    const send = (body: unknown) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };

    req.resume();

    req.on('end', () => {
      if (req.method === 'POST' && req.url === '/v1/videos/generations') {
        starts++;

        return send({ request_id: `request-${starts}` });
      }

      return send(
        ready ? { status: 'done', video: { url: clipURL, duration: 1 } } : { status: 'pending' },
      );
    });
  });

  videos.listen(videoPort, '127.0.0.1');
  await once(videos, 'listening');
});

test.beforeEach(async ({ page }) => {
  chat.reset();
  starts = 0;
  ready = false;
  expect((await page.request.post('/api/browser/reset')).ok()).toBe(true);
  await page.goto(`/collections/${chatsSlug}/create`);
  await expect(composerInput(page)).toBeVisible();
});

test.afterAll(async () => {
  await chat.close();
  await new Promise<void>((resolve) => videos.close(() => resolve()));
});

async function opened(card: Locator) {
  await expect(async () => {
    if ((await card.getAttribute('data-state')) === 'closed') {
      await card.locator('.fb-tool-card__header').click();
    }

    await expect(card).toHaveAttribute('data-state', 'open', { timeout: 1000 });
  }).toPass();
}

async function ask(page: Page, reply: string) {
  chat.respond(
    {
      toolCalls: [
        {
          id: 'call-1',
          name: 'generate_video',
          input: { prompt, alt: 'A frog jumping into a pond', aspectRatio: '16:9', duration: 4 },
        },
      ],
    },
    { text: reply },
  );

  await fillComposer(page, 'Turn that photo into a short clip');
  await composerInput(page).press('Enter');
  await expect(page.getByText(reply)).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Started a video' }).click();
}

async function shoot(page: Page, card: Locator, name: string) {
  for (const theme of ['light', 'dark'] as const) {
    await page.evaluate(
      (value) => document.documentElement.setAttribute('data-theme', value),
      theme,
    );

    for (const width of [1280, 375]) {
      await page.setViewportSize({ width, height: 800 });
      await card.screenshot({ path: test.info().outputPath(`${name}-${width}-${theme}.png`) });
    }
  }

  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
  await page.setViewportSize({ width: 1280, height: 720 });
}

test('shows the job while it runs, through a reload, then the clip, which opens beside the chat', async ({
  page,
}) => {
  await ask(page, 'Your clip is on its way.');

  const card = page.locator('.fb-media-card');

  await opened(card);
  await expect(card.locator('.fb-tool-card__title')).toHaveText('Creating video');
  await expect(card.locator('.fb-media-card__prompt')).toHaveText(prompt);

  const placeholder = card.getByRole('img', { name: 'Creating video…' });

  await expect(placeholder).toHaveAttribute('aria-busy', 'true');
  await expect(placeholder.getByRole('progressbar')).toHaveAttribute('aria-valuenow', /^\d+$/);
  await expect(placeholder.getByRole('button', { name: 'Cancel' })).toBeVisible();
  await shoot(page, card, 'video-creating');

  await page.reload();
  await page.getByRole('button', { name: 'Started a video' }).click();
  await opened(card);
  await expect(card.locator('.fb-tool-card__title')).toHaveText('Creating video');
  expect(starts).toBe(1);

  ready = true;

  await expect(card.locator('.fb-tool-card__title')).toHaveText('Generate video', {
    timeout: 30_000,
  });

  const video = card.locator('video');

  await expect(video).toHaveAttribute('src', /.+/);
  await expect
    .poll(() => video.evaluate((element: HTMLVideoElement) => element.videoWidth))
    .toBe(320);
  await expect(card.getByRole('button', { name: 'Cancel' })).toHaveCount(0);
  await expect(card.getByRole('button', { name: 'Download' })).toBeVisible();
  await shoot(page, card, 'video-done');

  await card
    .getByRole('button', { name: 'Open A frog jumping into a pond beside the chat' })
    .click();

  await expect(page).toHaveURL(/panel=asset/);
  await page.screenshot({ path: test.info().outputPath('video-opened.png') });
  expect(starts).toBe(1);
});

test('cancels a running job from its card, which then saves nothing', async ({ page }) => {
  await ask(page, 'Your clip is on its way.');

  const card = page.locator('.fb-media-card');

  await opened(card);
  await card.getByRole('button', { name: 'Cancel' }).click();
  await expect(card.getByRole('alert')).toContainText('Video generation cancelled');
  await expect(card.getByRole('button', { name: 'Try again' })).toHaveCount(0);

  ready = true;
  await page.reload();
  await page.getByRole('button', { name: 'Started a video' }).click();
  await opened(card);
  await expect(card.getByRole('alert')).toContainText('Video generation cancelled');
  await expect(card.locator('video')).toHaveCount(0);
  await shoot(page, card, 'video-cancelled');
  expect(starts).toBe(1);
});
