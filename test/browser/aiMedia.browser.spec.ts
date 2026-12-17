import { once } from 'node:events';
import { createServer, type Server } from 'node:http';

import { expect, type Locator, test } from '@playwright/test';

import { startStubChatModel, type StubChatModel } from '../__helpers/shared/StubChatModel';
import { composerInput, fillComposer } from './__helpers/composer';
import { chatsSlug, imagePort, modelPort } from './fixtures/ai-media/shared';

const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAUAAAACgCAIAAADywSLLAAADW0lEQVR42u3T2Y2UBxCF0QmHIAiRZzCLwWBWs9jgjX03FBBKJYF4Gw1SC2t6uv7795FOBFX3OzhbDYQ6cAIQMDAR8LlqIJSAQcDASMA/VQOhBAwCBkYCPl8NhBIwCBgYCfhCNRBKwCBgYCTgi9VAKAGDgIGRgC9VA6EEDAIGRgL+uRoIJWAQMDAS8OVqIJSAQcDASMBXqoFQAgYBAyMB/1INhBIwCBgYCfhqNRBKwCBgYCTga9VAKAGDgIGRgH+tBkIJGAQMjAR8vRoIJWAQMDAS8I1qIJSAQcDASMA3q4FQAgYBAyMB36oGQgmY/+3UmdPb4pgCJiZXSW8/4NvVcNiOi93MOzYTMIuLVswCZj3dKnlTwHeq2Teh3X7PKwUsXRkLGOnKeCTg36pZt9Wne9i+PVfA0pWxgJGujEcCvlvNmuj2iHW/W8Dq1bCAka6MRwK+V006cf6g9b1ewOrVsICRroxHAr5fTSIRHtM6ZiBg9WpYwKhXwyMBP6gmi+q2KH0MAlavhgWMejU8EvDv1USQ2YkKXYWABYyAUa+GRwL+o5qFk9bOxG1DwAJGwKhXwyMBP6xmyRS1Y1nzELCAETDq1fBIwI+qWSwtjQhaiIAFjIARsIBHAv6zmmUS0qCUkQhYwAgYAQt4JOC/qlkmFQ1KGYmABYyAEbCARwL+u5plUtGglJEIWMOk1itgARMe8D/VLJaWRgQtRMACRsBoWL0jAf9bzZIpasey5iFgASNgNKzekYAfV7NwutqZuG0IWMOk1itgDRNc77eAn1QTQWMnKnQVAtYwp3MnIWANqzd4DwdPq8kiuS1KH4OABSxgAaNh9Y4E/KyaRPI7pnXMQMAaVq+AkbF0RwJ+Xk06Wf6g9b1ewBpWr4CRsXRHAn5RzZrI9Yh1v1vAMpaugJGxdEcCflnNuu1Vuvv2XAHLWLoCRsbSHQn4VTX7ZjXpeqWAlaxbAaNk3Y4E/LoaDltUtN6xmYBZVs8OLmBiknbM4wb8phoIJWAQMDAS8NtqIJSAQcDASMDvqoFQAgYBAyMBv68GQgkYBAyMBPxfNRBKwCBgYCTgD9VAKAGDgIGRgD9WA6EEDAIGRgKuaiCUgEHAwEjAn6qBUAIGAQMjAX+uBkIJGAQMjAT8pRoI9RVMHpUxYfRHKQAAAABJRU5ErkJggg==';

const prompt = 'A wide photo of a frog on a leaf, with space on the left for a headline';

let chat: StubChatModel;
let images: Server;
let imageCalls = 0;
let hold: Promise<void> = Promise.resolve();

test.setTimeout(120_000);

test.beforeAll(async () => {
  chat = await startStubChatModel(modelPort);

  images = createServer((req, res) => {
    const chunks: Buffer[] = [];

    req.on('data', (chunk: Buffer) => chunks.push(chunk));

    req.on('end', () => {
      imageCalls++;

      const { n = 1 } = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { n?: number };

      void hold.then(() => {
        res.writeHead(200, { 'content-type': 'application/json' });

        res.end(
          JSON.stringify({
            created: 1,
            data: Array.from({ length: n }, () => ({ b64_json: PNG })),
          }),
        );
      });
    });
  });

  images.listen(imagePort, '127.0.0.1');
  await once(images, 'listening');
});

test.beforeEach(async ({ context, page }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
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

  await expect(card.locator('.fb-tool-card__title')).toHaveText('Creating image');
  await opened(card);
  const placeholder = card.getByRole('img', { name: 'Creating image…' });

  await expect(placeholder).toHaveAttribute('aria-busy', 'true');
  await expect(placeholder).toContainText('Creating image…');
  await expect(placeholder.getByRole('progressbar')).toHaveAttribute('aria-valuenow', /^\d+$/);
  await expect(card.locator('.fb-media-card__prompt')).toHaveText(prompt);
  await card.screenshot({ path: test.info().outputPath('creating.png') });

  release();

  await expect(page.getByText('Here is your photo.')).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Generated 1 image' }).click();
  await opened(card);
  await expect(card.locator('.fb-tool-card__title')).toHaveText('Generate image');
  await expect(card.locator('.fb-tool-card__subtitle')).toHaveText('2:1');
  await expect(card.locator('.fb-media-card__prompt')).toHaveText(prompt);

  const image = card.getByRole('img', { name: 'A frog on a leaf' });

  await expect(image).toBeVisible();
  await expect
    .poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth))
    .toBe(320);
  expect(imageCalls).toBe(1);
  await expect(page).not.toHaveURL(/panel=/);
  await card.screenshot({ path: test.info().outputPath('generated-1280.png') });
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  await card.screenshot({ path: test.info().outputPath('generated-1280-dark.png') });
  await page.setViewportSize({ width: 375, height: 800 });
  await card.screenshot({ path: test.info().outputPath('generated-375-dark.png') });
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
  await card.screenshot({ path: test.info().outputPath('generated-375.png') });
  await page.setViewportSize({ width: 1280, height: 720 });

  await card.getByRole('button', { name: 'Copy prompt' }).click();
  await expect(card.getByRole('button', { name: 'Copied' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(prompt);

  const download = page.waitForEvent('download');

  await card.getByRole('button', { name: 'Download' }).click();
  const filename = (await download).suggestedFilename();

  expect(filename).toMatch(/^a-frog-on-a-leaf(-\d+)?\.png$/);

  await card.getByRole('button', { name: 'Open A frog on a leaf beside the chat' }).click();

  await expect(page).toHaveURL(/panel=asset/);
  await expect(page.getByRole('toolbar', { name: 'Image' })).toContainText('320 × 160');
  await page.screenshot({ path: test.info().outputPath('opened.png') });
  expect(imageCalls).toBe(1);

  await page.getByRole('button', { name: 'More options' }).last().click();
  await expect(page.getByRole('menuitem', { name: 'Download image' })).toBeVisible();
  await page.getByRole('menuitem', { name: 'Copy image' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Copied image.' })).toBeVisible();
  expect(
    await page.evaluate(async () => (await navigator.clipboard.read())[0]?.types ?? []),
  ).toContain('image/png');

  const assets = async () => {
    const response = await page.request.get('/api/frogbot-chat-assets?limit=0&depth=0');

    return ((await response.json()) as { totalDocs: number }).totalDocs;
  };

  const stored = await assets();

  await card.getByRole('button', { name: 'Edit A frog on a leaf' }).click();

  await expect(
    page
      .getByRole('list', { name: 'Attachments' })
      .getByRole('img', { name: filename, exact: true }),
  ).toBeVisible();
  await expect(composerInput(page)).toBeFocused();
  expect(await assets()).toBe(stored);
  expect(imageCalls).toBe(1);
});

test('shows several candidates as one large image and a rail to pick from', async ({ page }) => {
  chat.respond(
    {
      toolCalls: [
        {
          id: 'call-1',
          name: 'generate_image',
          input: { prompt, alt: 'A frog on a leaf', n: 2, aspectRatio: '2:1' },
        },
      ],
    },
    { text: 'Here are two.' },
  );

  await fillComposer(page, 'Make two wide photos');
  await composerInput(page).press('Enter');
  await expect(page.getByText('Here are two.')).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Generated 2 images' }).click();

  const card = page.locator('.fb-media-card');

  await opened(card);
  await expect(card.locator('.fb-tool-card__title')).toHaveText('Generate image');

  const rail = card.getByRole('group', { name: 'Generated images' });
  const first = rail.getByRole('button', { name: 'Show generated image 1' });
  const second = rail.getByRole('button', { name: 'Show generated image 2' });

  await expect(first).toHaveAttribute('aria-pressed', 'true');
  await second.click();
  await expect(second).toHaveAttribute('aria-pressed', 'true');
  await expect(first).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('Home');
  await expect(first).toHaveAttribute('aria-pressed', 'true');
  await expect(first).toBeFocused();
  await card.screenshot({ path: test.info().outputPath('two-candidates.png') });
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

  const card = page.locator('.fb-media-card');

  await expect(card.locator('.fb-tool-card__title')).toHaveText('Failed: Generate image');
  await opened(card);
  await expect(card.getByRole('alert')).toContainText('Image generation failed');
  expect(imageCalls).toBe(0);

  chat.respond({ text: 'Trying again.' });
  await card.getByRole('alert').getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('Try generating that image again.')).toBeVisible();
  await expect(page.getByText('Trying again.')).toBeVisible({ timeout: 30_000 });
});
