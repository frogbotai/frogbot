import path from 'node:path';

import { expect, test } from '@playwright/test';

import {
  buildGallery,
  fontsCss,
  renderGallery,
  standaloneStack,
  stylesheet,
} from './fixtures/ui-parity/build';

let js = '';
let css = '';

test.beforeAll(async () => {
  [js, css] = await Promise.all([
    buildGallery(path.join(import.meta.dirname, 'fixtures', 'ui-parity', 'message-size.tsx')),
    stylesheet([...standaloneStack, fontsCss]),
  ]);
});

test('message text grows with the root font size', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await renderGallery(page, { css, js, theme: 'light', admin: false });

  await page.evaluate(() => {
    document.documentElement.style.fontSize = '20px';
  });

  const paragraphs = page.locator('.fb-message--user .fb-markdown__paragraph');

  await expect(paragraphs.first()).toBeVisible();

  for (const paragraph of await paragraphs.all()) {
    await expect(paragraph).toHaveCSS('font-size', '17.5px');
  }
});
