import path from 'node:path';

import { expect, type Page, test } from '@playwright/test';

const shots = process.env.RECORD_PANEL_UPLOAD_DIR;
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

const created: number[] = [];

const panel = (page: Page) => page.locator('.fb-record-panel');
const body = (page: Page) => panel(page).locator('.fb-record-panel__body');

async function upload(page: Page) {
  const name = `panel-image-${Date.now()}.png`;
  const response = await page.request.post('/api/files', {
    multipart: { file: { buffer: png, mimeType: 'image/png', name } },
  });

  expect(response.ok(), await response.text()).toBe(true);
  const { doc } = (await response.json()) as { doc: { id: number } };
  created.push(doc.id);

  return doc.id;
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
  const id = await upload(page);
  await page.goto(`/collections/files?record=${id}`);

  const manager = body(page).locator('.file-manager');
  const fields = body(page).locator('.collection-edit__main .document-fields').first();
  const image = manager.locator('img').first();
  await expect(manager).toBeVisible();
  await expect(fields).toBeAttached();

  const managerBox = (await manager.boundingBox())!;
  const fieldsBox = (await fields.boundingBox())!;
  expect(managerBox.y).toBeLessThan(fieldsBox.y);

  await expect(image).toBeInViewport();
  await expect(manager.locator('.file-details, .file-manager__toolbar').first()).toBeInViewport();
  await shoot(page, 'upload');
});

test('a record without an upload keeps the block layout', async ({ page }) => {
  const me = await page.request.get('/api/users/me');
  const { user } = (await me.json()) as { user: { id: number } };
  await page.goto(`/collections/users?record=${user.id}`);

  const wrapper = body(page).locator('.collection-edit__main-wrapper');
  await expect(wrapper).toBeAttached();
  await expect(wrapper).toHaveCSS('display', 'block');
});
