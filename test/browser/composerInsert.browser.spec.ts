import path from 'node:path';

import { expect, test } from '@playwright/test';

import {
  buildGallery,
  renderGallery,
  standaloneStack,
  stylesheet,
} from './fixtures/ui-parity/build';

let js = '';
let css = '';

test.beforeAll(async () => {
  [js, css] = await Promise.all([
    buildGallery(path.join(import.meta.dirname, 'fixtures', 'ui-parity', 'composer-insert.tsx')),
    stylesheet(standaloneStack),
  ]);
});

test('a control in the composer row inserts at the caret and leaves the prompt focused', async ({
  page,
}) => {
  await renderGallery(page, { css, js, theme: 'light', admin: false });

  const prompt = page.getByRole('textbox', { name: 'Message' });

  await page.getByRole('button', { name: 'Snippet' }).click();
  await expect(prompt).toHaveText('{name}');
  await expect(prompt).toBeFocused();

  await page.keyboard.type(' and');
  await page.keyboard.press('Home');
  await page.keyboard.type('Hi ');
  await page.getByRole('button', { name: 'Snippet' }).click();

  await expect(prompt).toHaveText('Hi {name}{name} and');
  await expect(prompt).toBeFocused();

  await page.keyboard.type('!');
  await expect(prompt).toHaveText('Hi {name}!{name} and');
});

test('a + menu item inserts at the caret and gives focus back to the prompt', async ({ page }) => {
  await renderGallery(page, { css, js, theme: 'light', admin: false });

  const prompt = page.getByRole('textbox', { name: 'Message' });

  await prompt.click();
  await page.keyboard.type('Hello world');
  await page.keyboard.press('Home');
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Add files and more' }).click();
  await page.getByRole('menuitem', { name: 'Menu snippet' }).click();

  await expect(prompt).toHaveText('{menu}Hello world');
  await expect(prompt).toBeFocused();

  await page.getByRole('button', { name: 'Add files and more' }).click();
  await page.keyboard.press('Escape');

  await expect(page.getByRole('button', { name: 'Add files and more' })).toBeFocused();
});

test('the + button shows a pointer, like every other composer control', async ({ page }) => {
  await renderGallery(page, { css, js, theme: 'light', admin: false });

  await expect(page.getByRole('button', { name: 'Add files and more' })).toHaveCSS(
    'cursor',
    'pointer',
  );
});
