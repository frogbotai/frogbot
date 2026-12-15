import { once } from 'node:events';
import { createServer, type Server } from 'node:http';

import { expect, type Locator, test } from '@playwright/test';

import { startStubChatModel, type StubChatModel } from '../__helpers/shared/StubChatModel';
import { composerInput, fillComposer } from './__helpers/composer';
import { chatsSlug, imagePort, modelPort } from './fixtures/ai-media/shared';

const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAADUlEQVR4nGNgaGAAIgADhwEBNuNewQAAAABJRU5ErkJggg==';

const prompt = 'A wide photo of a frog on a leaf, with space on the left for a headline';

let chat: StubChatModel;
let images: Server;
let imageCalls = 0;
let hold: Promise<void> = Promise.resolve();

test.setTimeout(120_000);

test.beforeAll(async () => {
  chat = await startStubChatModel(modelPort);

  images = createServer((req, res) => {
    req.resume();

    req.on('end', () => {
      imageCalls++;

      void hold.then(() => {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ created: 1, data: [{ b64_json: PNG }] }));
      });
    });
  });

  images.listen(imagePort, '127.0.0.1');
  await once(images, 'listening');
});

test.beforeEach(async ({ page }) => {
  chat.reset();
  imageCalls = 0;
  hold = Promise.resolve();
  expect((await page.request.post('/api/browser/reset')).ok()).toBe(true);
  await page.goto(`/collections/${chatsSlug}/create`);
  await expect(composerInput(page)).toBeVisible();
});

test.afterAll(async () => {
  await chat.close();
  await new Promise<void>((resolve) => images.close(() => resolve()));
});

async function opened(card: Locator) {
  if ((await card.getAttribute('data-state')) === 'closed') {
    await card.locator('.fb-tool-card__header').click();
  }

  await expect(card).toHaveAttribute('data-state', 'open');
}

test('shows the image on the step with the prompt under it, and opens it beside the chat on a click', async ({
  page,
}) => {
  let release = () => undefined as void;

  hold = new Promise<void>((resolve) => {
    release = resolve;
  });

  chat.respond(
    {
      toolCalls: [
        {
          id: 'call-1',
          name: 'generate_image',
          input: { prompt, alt: 'A frog on a leaf', aspectRatio: '2:1' },
        },
      ],
    },
    { text: 'Here is your photo.' },
  );

  await fillComposer(page, 'Make a wide photo with space on the left for my headline');
  await composerInput(page).press('Enter');

  const card = page.locator('.fb-media-card');

  await expect(card).toContainText('Creating image…');
  await expect(card.locator('.fb-media-card__frame--pending')).toBeVisible();

  release();

  await expect(page.getByText('Here is your photo.')).toBeVisible({ timeout: 30_000 });
  await opened(card);
  await expect(card.locator('.fb-tool-card__title')).toHaveText('Generated image');
  await expect(card.locator('.fb-tool-card__subtitle')).toHaveText(prompt);

  const image = card.getByRole('img', { name: 'A frog on a leaf' });

  await expect(image).toBeVisible();
  await expect
    .poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth))
    .toBe(2);
  expect(imageCalls).toBe(1);
  await expect(page).not.toHaveURL(/panel=/);

  await card.getByRole('button', { name: 'Open A frog on a leaf beside the chat' }).click();

  await expect(page).toHaveURL(/panel=asset/);
  expect(imageCalls).toBe(1);
});

test('shows why a generation failed', async ({ page }) => {
  chat.respond(
    {
      toolCalls: [
        {
          id: 'call-1',
          name: 'generate_image',
          input: { prompt, alt: 'A frog', model: 'images/missing' },
        },
      ],
    },
    { text: 'That model is not available.' },
  );

  await fillComposer(page, 'Make a frog photo');
  await composerInput(page).press('Enter');
  await expect(page.getByText('That model is not available.')).toBeVisible({ timeout: 30_000 });

  await expect(
    page.locator('.fb-media-card .fb-tool-card__title', { hasText: 'Image generation failed' }),
  ).toBeVisible();
  expect(imageCalls).toBe(0);
});
