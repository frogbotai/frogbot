import path from 'node:path';

import { expect, type Locator, type Page, test } from '@playwright/test';

const shots = process.env.RECORD_PANEL_UPLOAD_DIR;
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

const pdf = Buffer.from(
  '%PDF-1.1\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n',
);

const created: number[] = [];

const panel = (page: Page) => page.locator('.fb-record-panel');
const body = (page: Page) => panel(page).locator('.fb-record-panel__body');
const manager = (page: Page) => body(page).locator('.file-manager');
const fields = (page: Page) =>
  body(page).locator('.collection-edit__main .document-fields').first();

async function upload(page: Page, file: { buffer: Buffer; ext: string; mimeType: string }) {
  const name = `panel-file-${Date.now()}.${file.ext}`;
  const response = await page.request.post('/api/files', {
    multipart: { file: { buffer: file.buffer, mimeType: file.mimeType, name } },
  });

  expect(response.ok(), await response.text()).toBe(true);
  const { doc } = (await response.json()) as { doc: { id: number } };
  created.push(doc.id);

  return doc.id;
}

const image = (page: Page) => upload(page, { buffer: png, ext: 'png', mimeType: 'image/png' });

async function expectAboveFields(page: Page, top: Locator) {
  await expect(top).toBeVisible();
  await expect(fields(page)).toBeAttached();
  expect((await top.boundingBox())!.y).toBeLessThan((await fields(page).boundingBox())!.y);
}

async function shoot(page: Page, name: string) {
  if (!shots) return;
  const clip = (await panel(page).boundingBox())!;
  await page.screenshot({ clip, path: path.join(shots, `${name}.png`) });
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
});

test.afterEach(async ({ page }) => {
  for (const id of created.splice(0)) await page.request.delete(`/api/files/${id}`);
});

test('an upload record shows the image and its toolbar above the fields', async ({ page }) => {
  const id = await image(page);
  await page.goto(`/collections/files?record=${id}`);

  await expectAboveFields(page, manager(page));
  await expect(manager(page).locator('img').first()).toBeInViewport();
  await expect(manager(page).getByRole('button').first()).toBeInViewport();
  await shoot(page, 'upload');
});

test('an image in the expanded chat side panel stays above its fields', async ({ page }) => {
  const id = await image(page);
  await page.goto(`/collections/chats/create?panel=record:files/${id}`);
  await expect(manager(page)).toBeVisible();

  await page
    .locator('.fb-side-panel-host')
    .evaluate((node) => node.classList.add('fb-side-panel-host--expanded'));

  await expect
    .poll(() => body(page).evaluate((node) => node.getBoundingClientRect().width))
    .toBeGreaterThan(1024);

  await expectAboveFields(page, manager(page));
  await expect(body(page).locator('.file-manager__panel')).toHaveCSS('position', 'static');
  expect((await manager(page).boundingBox())!.y).toBeGreaterThanOrEqual(
    (await body(page).boundingBox())!.y,
  );
  await expect(manager(page).getByRole('button').first()).toBeInViewport();
  await expect(manager(page).locator('img').first()).toBeInViewport();
  await shoot(page, 'chat-expanded');
});

test('a PDF record shows its preview above the fields', async ({ page }) => {
  const id = await upload(page, { buffer: pdf, ext: 'pdf', mimeType: 'application/pdf' });
  await page.goto(`/collections/files?record=${id}`);

  await expectAboveFields(page, body(page).locator('.pdf-preview'));
});

test('a record without an upload keeps the block layout', async ({ page }) => {
  const me = await page.request.get('/api/users/me');
  const { user } = (await me.json()) as { user: { id: number } };
  await page.goto(`/collections/users?record=${user.id}`);

  const wrapper = body(page).locator('.collection-edit__main-wrapper');
  await expect(wrapper).toBeAttached();
  await expect(wrapper).toHaveCSS('display', 'block');
});
