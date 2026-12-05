import path from 'node:path';

import { expect, type Locator, type Page } from '@playwright/test';

import { composerInput } from './__helpers/composer';
import { test } from './__helpers/questionTest';
import { chatsSlug, toolRunPath } from './fixtures/question/shared';

const shots = process.env.CHAT_DETAIL_SCREENSHOTS;

test.use({ deviceScaleFactor: shots ? 2 : 1 });
test.setTimeout(120_000);

const firstLine = 'Read 3 pages, used search docs ×2, ran a command';

type Level = 'verbose' | 'normal' | 'focus';

async function openToolRun(
  page: Page,
  { approval = true, detail = 'normal' }: { approval?: boolean; detail?: Level } = {},
) {
  expect((await page.request.post('/api/browser/reset')).ok()).toBe(true);

  const query = new URLSearchParams({
    ...(approval ? {} : { approval: '0' }),
    ...(detail === 'normal' ? {} : { detail }),
  });

  const created = await page.request.post(`/api${toolRunPath}?${query}`);

  expect(created.ok()).toBe(true);

  const { chatId } = (await created.json()) as { chatId: string | number };

  await page.goto(`/collections/${chatsSlug}/${chatId}`);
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

test('shows every level the agent’s chat.detail sets, with no detail control in the composer', async ({
  page,
}) => {
  await openToolRun(page, { approval: false, detail: 'verbose' });

  await expect(page.locator('.fb-chat__composer')).toBeVisible();
  await expect(page.getByRole('button', { name: /detail/i })).toHaveCount(0);
  await expect(thread(page).locator('[data-part="run"]:visible')).toHaveCount(0);
  await expect(thread(page).locator('[data-part="tool"]:visible')).toHaveCount(8);
  await expect(thread(page).locator('[data-part="reasoning"]:visible')).toHaveCount(2);

  await openToolRun(page, { approval: false, detail: 'focus' });

  await expect(thread(page).locator('[data-part="run"]:visible')).toHaveCount(0);
  await expect(thread(page).locator('[data-part="tool"]:visible')).toHaveCount(1);
  await expect(thread(page).locator('[data-part="tool"][data-state="output-error"]')).toBeVisible();
  await expect(thread(page).locator('.fb-todo-tool')).toBeVisible();
});

async function pickOnAccount(page: Page, label: 'Agent default' | 'Verbose' | 'Normal' | 'Focus') {
  await page.goto('/account');

  const setting = page.locator('.payload-settings__chat-detail');

  await expect(setting).toBeVisible();
  await expect(
    page.locator('.payload-settings__theme + .payload-settings__chat-detail'),
  ).toHaveCount(1);

  await setting.locator('#chat-detail-select').click();

  const saved = page.waitForResponse(
    (response) =>
      response.url().includes('/payload-preferences/chat-detail') &&
      response.request().method() === 'POST',
  );

  await page.locator('.rs__menu .rs__option', { hasText: label }).click();

  expect((await saved).ok()).toBe(true);
  await expect(setting.locator('.rs__single-value')).toHaveText(label);
}

test('a level picked on the account page, next to Theme, wins over the agent’s chat.detail', async ({
  page,
}) => {
  await openToolRun(page, { approval: false, detail: 'verbose' });

  const chat = page.url();

  await page.goto('/account');

  await expect(page.locator('.payload-settings__chat-detail .rs__single-value')).toHaveText(
    'Agent default',
  );

  await pickOnAccount(page, 'Focus');
  await page.reload();

  await expect(page.locator('.payload-settings__chat-detail .rs__single-value')).toHaveText(
    'Focus',
  );

  await page.goto(chat);
  await expect(page.getByText('Redeploying staging now.')).toBeVisible();

  await expect(thread(page).locator('[data-part="run"]:visible')).toHaveCount(0);
  await expect(thread(page).locator('[data-part="tool"]:visible')).toHaveCount(1);
  await expect(thread(page).locator('[data-part="reasoning"]:visible')).toHaveCount(0);

  await pickOnAccount(page, 'Normal');
  await page.goto(chat);

  await expect(thread(page).locator('[data-part="run"]:visible').first()).toBeVisible();

  await pickOnAccount(page, 'Agent default');
  await page.goto(chat);

  await expect(thread(page).locator('[data-part="tool"]:visible')).toHaveCount(8);
});

type Box = { x: number; y: number; width: number; height: number };

const contains = (outer: Box, inner: Box) =>
  inner.x >= outer.x - 0.5 &&
  inner.y >= outer.y - 0.5 &&
  inner.x + inner.width <= outer.x + outer.width + 0.5 &&
  inner.y + inner.height <= outer.y + outer.height + 0.5;

const overlap = (one: Box, two: Box) =>
  one.x < two.x + two.width - 0.5 &&
  two.x < one.x + one.width - 0.5 &&
  one.y < two.y + two.height - 0.5 &&
  two.y < one.y + one.height - 0.5;

const snippet = (control: Locator) => control.evaluate((node) => node.outerHTML.slice(0, 160));

test('fits every mobile composer control and label inside the composer without overlap', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openToolRun(page, { approval: false });

  const composer = page.locator('.fb-chat__composer');

  await composerInput(page).fill('Check the staging deploy');
  await expect(composer.locator('.fb-composer__submit')).toBeVisible();
  await expect(composer.getByRole('switch', { name: 'Auto-approve' })).toBeVisible();

  const panel = (await composer.locator('.fb-composer__panel').boundingBox())!;

  expect(panel.x).toBeGreaterThanOrEqual(0);
  expect(panel.x + panel.width).toBeLessThanOrEqual(375);

  const footer = composer.locator('.fb-composer__controls');
  const controls = await footer
    .locator(
      'button, label, input:not([type="file"]), select, a, [role="switch"], [role="combobox"]',
    )
    .filter({ visible: true })
    .all();

  expect(controls.length).toBeGreaterThanOrEqual(4);

  for (const control of controls) {
    expect(contains(panel, (await control.boundingBox())!), await snippet(control)).toBe(true);
  }

  const items = await footer
    .locator(':scope > div > :not(input[type="file"])')
    .filter({ visible: true })
    .all();

  const boxes = await Promise.all(items.map(async (item) => (await item.boundingBox())!));

  for (const [index, box] of boxes.entries()) {
    for (const [offset, other] of boxes.slice(index + 1).entries()) {
      expect(
        overlap(box, other),
        `${await snippet(items[index])} overlaps ${await snippet(items[index + offset + 1])}`,
      ).toBe(false);
    }
  }

  for (const picker of await footer
    .locator('.fb-composer-select__trigger, .fb-model-selector__trigger')
    .filter({ visible: true })
    .all()) {
    expect((await picker.boundingBox())!.width).toBeGreaterThanOrEqual(64);
  }

  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
});

test('screenshots every level, width and theme', async ({ page }) => {
  test.skip(!shots, 'Set CHAT_DETAIL_SCREENSHOTS to a folder to save the PR screenshots.');

  for (const level of ['verbose', 'normal', 'focus'] as const) {
    await openToolRun(page, { detail: level });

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

  await page.goto('/account');
  await expect(page.locator('.payload-settings__chat-detail')).toBeVisible();

  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: width === 375 ? 1500 : 1100 });

    for (const theme of ['light', 'dark']) {
      await page.evaluate(
        (value) => document.documentElement.setAttribute('data-theme', value),
        theme,
      );

      await page.locator('.payload-settings').scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(shots!, `account-${width}-${theme}.png`) });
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

      await expect(page.locator('.fb-chat__composer')).toBeVisible();
      await page.screenshot({ path: path.join(shots!, `composer-${width}-${theme}.png`) });
    }
  }
});
