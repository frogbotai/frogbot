import path from 'node:path';

import { expect, type Page } from '@playwright/test';

import { test } from './__helpers/questionTest';
import { chatsSlug, toolRunPath } from './fixtures/question/shared';

const shots = process.env.CHAT_DETAIL_SCREENSHOTS;

test.use({ deviceScaleFactor: shots ? 2 : 1 });
test.setTimeout(120_000);

const firstLine = 'Read 3 pages, used Search docs ×2, ran a command';

async function openToolRun(page: Page, { approval = true } = {}) {
  expect((await page.request.post('/api/browser/reset')).ok()).toBe(true);

  const created = await page.request.post(`/api${toolRunPath}${approval ? '' : '?approval=0'}`);

  expect(created.ok()).toBe(true);

  const { chatId } = (await created.json()) as { chatId: string | number };

  await page.goto(`/collections/${chatsSlug}/${chatId}`);
  await expect(page.getByText('Redeploying staging now.')).toBeVisible();
}

async function pick(page: Page, level: 'Verbose' | 'Normal' | 'Focus') {
  const saved = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === '/api/payload-preferences/chat-detail' &&
      response.request().method() === 'POST',
  );

  await page.getByRole('button', { name: /^Detail: / }).click();
  await page.getByRole('menuitemradio', { name: level }).click();
  expect((await saved).ok()).toBe(true);
}

async function save(page: Page, level: 'verbose' | 'normal' | 'focus') {
  const saved = await page.request.post('/api/payload-preferences/chat-detail', {
    data: { value: level },
  });

  expect(saved.ok()).toBe(true);
  await page.reload();
  await expect(page.getByText('Redeploying staging now.')).toBeVisible();
}

const thread = (page: Page) => page.locator('.fb-message-list');

test.afterEach(async ({ page }) => {
  expect((await page.request.post('/api/browser/reset')).ok()).toBe(true);
});

test('folds each run into a worded line that opens to its cards, keeping the error and the to-do card out', async ({
  page,
}) => {
  await openToolRun(page);

  const line = thread(page).getByRole('button', { name: firstLine });

  await expect(line).toBeVisible();
  await expect(
    thread(page).getByRole('button', { name: 'Ran a command', exact: true }),
  ).toBeVisible();
  await expect(thread(page).locator('[data-part="tool"][data-state="output-error"]')).toHaveCount(
    1,
  );
  await expect(thread(page).locator('.fb-todo-tool')).toBeVisible();
  await expect(thread(page).locator('[data-part="tool"]:visible')).toHaveCount(1);
  await expect(page.locator('.fb-chat__dock [data-part="tool"]')).toHaveCount(1);

  await line.click();

  await expect(line).toHaveAttribute('aria-expanded', 'true');
  await expect(thread(page).locator('[data-part="tool"]:visible')).toHaveCount(7);
});

test('switches between verbose, normal and focus, and keeps the pick after a reload', async ({
  page,
}) => {
  await openToolRun(page, { approval: false });
  await pick(page, 'Verbose');

  await expect(thread(page).locator('[data-part="run"]:visible')).toHaveCount(0);
  await expect(thread(page).locator('[data-part="tool"]:visible')).toHaveCount(8);
  await expect(thread(page).locator('[data-part="reasoning"]:visible')).toHaveCount(2);

  await pick(page, 'Focus');

  await expect(thread(page).locator('[data-part="run"]:visible')).toHaveCount(0);
  await expect(thread(page).locator('[data-part="tool"]:visible')).toHaveCount(1);
  await expect(thread(page).locator('.fb-todo-tool')).toBeVisible();

  await page.reload();

  await expect(page.getByRole('button', { name: /^Detail: / })).toContainText('Focus');
  await expect(thread(page).locator('[data-part="run"]:visible')).toHaveCount(0);
});

test('screenshots every level, width and theme', async ({ page }) => {
  test.skip(!shots, 'Set CHAT_DETAIL_SCREENSHOTS to a folder to save the PR screenshots.');

  await openToolRun(page);

  for (const level of ['verbose', 'normal', 'focus'] as const) {
    await save(page, level);

    for (const width of [375, 1280]) {
      await page.setViewportSize({ width, height: width === 375 ? 2200 : 1600 });

      for (const theme of ['light', 'dark']) {
        await page.evaluate(
          (value) => document.documentElement.setAttribute('data-theme', value),
          theme,
        );

        await page.mouse.move(0, 0);

        await page.screenshot({
          path: path.join(shots!, `${level}-${width}-${theme}.png`),
        });
      }
    }
  }

  await openToolRun(page, { approval: false });

  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: width === 375 ? 812 : 900 });

    for (const theme of ['light', 'dark']) {
      await page.evaluate(
        (value) => document.documentElement.setAttribute('data-theme', value),
        theme,
      );

      await page.getByRole('button', { name: /^Detail: / }).click();
      await expect(page.getByRole('menuitemradio', { name: 'Focus' })).toBeVisible();
      await page.screenshot({ path: path.join(shots!, `menu-${width}-${theme}.png`) });
      await page.keyboard.press('Escape');
    }
  }
});
