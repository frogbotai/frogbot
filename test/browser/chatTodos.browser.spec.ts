import path from 'node:path';

import { expect, type Page } from '@playwright/test';

import { test } from './__helpers/questionTest';
import { chatsSlug, todoChatPath } from './fixtures/question/shared';

const shots = process.env.CHAT_TODO_SCREENSHOTS;

test.use({ deviceScaleFactor: shots ? 2 : 1 });
test.setTimeout(120_000);

type State = 'mid' | 'long' | 'done' | 'next' | 'failed' | 'rtl';

async function openTodoChat(page: Page, state: State) {
  expect((await page.request.post('/api/browser/reset')).ok()).toBe(true);

  const created = await page.request.post(`/api${todoChatPath}?state=${state}`);

  expect(created.ok()).toBe(true);

  const { chatId } = (await created.json()) as { chatId: string | number };

  await page.goto(`/collections/${chatsSlug}/${chatId}`);
  await expect(page.locator('.fb-message-list [data-part="run"]').first()).toBeVisible();
}

const row = (page: Page) => page.locator('.fb-chat__composer > .fb-todo-row');
const thread = (page: Page) => page.locator('.fb-message-list');

test.afterEach(async ({ page }) => {
  expect((await page.request.post('/api/browser/reset')).ok()).toBe(true);
});

test('shows one plan row first in the composer, opening to every task, with the calls folded', async ({
  page,
}) => {
  await openTodoChat(page, 'mid');

  const button = row(page).getByRole('button');

  await expect(button).toHaveText('1 of 3 done · Checking the preview');
  await expect(page.locator('.fb-chat__composer > :first-child')).toHaveClass(/fb-todo-row/);
  await expect(page.locator('.fb-todo-row')).toHaveCount(1);
  await expect(thread(page).locator('[data-part="tool"]:visible')).toHaveCount(0);
  await expect(row(page).locator('.fb-glow-spinner')).toHaveCount(0);

  await button.click();

  await expect(button).toHaveAttribute('aria-expanded', 'true');
  await expect(row(page).getByRole('listitem')).toHaveCount(3);

  await page.keyboard.press('Escape');

  await expect(button).toHaveAttribute('aria-expanded', 'false');
  await expect(button).toBeFocused();
});

test('scrolls a long plan inside its row', async ({ page }) => {
  await openTodoChat(page, 'long');
  await row(page).getByRole('button').click();

  const list = row(page).locator('.fb-todo-row__list');
  const { clientHeight, scrollHeight } = await list.evaluate((node) => ({
    clientHeight: node.clientHeight,
    scrollHeight: node.scrollHeight,
  }));

  expect(scrollHeight).toBeGreaterThan(clientHeight);
  await expect(row(page).getByRole('listitem', { name: /Checking the preview/ })).toBeInViewport();
});

test('moves a finished plan into the conversation and gives the row to the next plan', async ({
  page,
}) => {
  await openTodoChat(page, 'done');

  await expect(row(page)).toHaveCount(0);
  await expect(thread(page).locator('.fb-todo-row button')).toHaveText('3 of 3 done');

  await openTodoChat(page, 'next');

  await expect(thread(page).locator('.fb-todo-row button')).toHaveText('3 of 3 done');
  await expect(row(page).getByRole('button')).toHaveText('0 of 2 done · Draft the release note');
});

test('keeps the row on a failed write, which shows only its error', async ({ page }) => {
  await openTodoChat(page, 'failed');

  await expect(row(page).getByRole('button')).toHaveText('1 of 3 done · Checking the preview');

  const failed = thread(page).locator('[data-part="tool"][data-status="error"]');

  await expect(failed).toContainText('The chat could not be saved.');
  await expect(failed.locator('.fb-todo-tool__items')).toHaveCount(0);
});

async function enterState(page: Page, state: State, open: boolean) {
  await openTodoChat(page, state);

  if (state === 'rtl') {
    await page.evaluate(() => document.documentElement.setAttribute('dir', 'rtl'));
  }

  if (open) await row(page).getByRole('button').click();

  if (state === 'failed') {
    await thread(page).locator('[data-part="tool"][data-status="error"]').scrollIntoViewIfNeeded();
  }
}

test('screenshots every plan state, width and theme', async ({ page }) => {
  test.skip(!shots, 'Set CHAT_TODO_SCREENSHOTS to a folder to save the PR screenshots.');

  const states: Array<[string, State, boolean]> = [
    ['collapsed', 'mid', false],
    ['expanded', 'mid', true],
    ['long', 'long', true],
    ['done', 'done', false],
    ['next', 'next', false],
    ['failed', 'failed', false],
    ['rtl', 'rtl', true],
  ];

  for (const [name, state, open] of states) {
    for (const width of [375, 1280]) {
      await page.setViewportSize({ width, height: width === 375 ? 812 : 800 });
      await enterState(page, state, open);
      await expect(page.locator('.fb-chat__composer')).toBeVisible();

      for (const theme of ['light', 'dark']) {
        await page.evaluate(
          (value) => document.documentElement.setAttribute('data-theme', value),
          theme,
        );

        await page.mouse.move(0, 0);
        await page.screenshot({ path: path.join(shots!, `${name}-${width}-${theme}.png`) });
      }
    }
  }
});
