import path from 'node:path';

import { expect, type Locator, type Page } from '@playwright/test';

import { startStubChatModel, type StubChatModel } from '../__helpers/shared/StubChatModel';
import { composerInput, fillComposer } from './__helpers/composer';
import { test } from './__helpers/questionTest';
import { chatsSlug, toolRunPath } from './fixtures/question/shared';

const shots = process.env.CHAT_DETAIL_SCREENSHOTS;

test.use({ deviceScaleFactor: shots ? 2 : 1 });
test.setTimeout(120_000);

const firstLine = 'Read 3 pages, ran a command, used search docs ×2';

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

let model: StubChatModel;

test.beforeAll(async ({ modelPort }) => {
  model = await startStubChatModel(modelPort);
});

test.afterEach(async ({ page }) => {
  expect((await page.request.post('/api/browser/reset')).ok()).toBe(true);
});

test.afterAll(async () => {
  await model.close();
});

test('folds each run into a worded line that opens to step lines, each opening its card, keeping the error and the Task List card out', async ({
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
  await expect(
    thread(page).locator('[data-part="tool"]:visible', { hasText: 'Task List' }),
  ).toHaveText(/Task List\s*3 steps/);
  await expect(thread(page).locator('[data-part="tool"]:visible')).toHaveCount(3);
  await expect(thread(page).locator('[data-waiting-tool-call] [data-part="tool"]')).toHaveCount(1);
  await expect(page.locator('.fb-chat__dock')).toHaveCount(0);

  await line.click();

  await expect(line).toHaveAttribute('aria-expanded', 'true');
  await expect(thread(page).locator('[data-part="tool"]:visible')).toHaveCount(9);
  await expect(line.locator('.fb-part-run__icon')).toBeVisible();

  const steps = line.locator('xpath=..').locator('.fb-tool-card--line');

  await expect(steps).toHaveCount(6);
  await expect(steps.locator('.fb-tool-card__body:visible')).toHaveCount(0);

  const first = steps.first();

  await expect(first.locator('.fb-tool-card__title')).toHaveText('Read page');
  await first.locator('.fb-tool-card__header').click();
  await expect(first.locator('.fb-tool-card__body')).toBeVisible();
  await expect(first.locator('.fb-tool-card__body')).toContainText('ci.example.com/deploys/812');
});

async function shootLine(page: Page, line: Locator, name: string) {
  if (!shots) return;

  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });

    const box = (await line.boundingBox())!;

    await page.screenshot({
      path: path.join(shots, `run-line-${name}-${colorScheme}.png`),
      clip: { x: box.x - 16, y: box.y - 12, width: box.width + 32, height: box.height + 24 },
    });
  }
}

async function firstLineOffsets(line: Locator) {
  return line.evaluate((toggle) => {
    const title = toggle.querySelector('.fb-part-run__title')!;
    const { top } = title.getBoundingClientRect();
    const lineHeight = Number.parseFloat(getComputedStyle(title).lineHeight);
    const center = (selector: string) => {
      const box = toggle.querySelector(selector)!.getBoundingClientRect();

      return Math.round((box.top + box.height / 2 - (top + lineHeight / 2)) * 100) / 100 + 0;
    };

    return {
      lines: Math.round(title.getBoundingClientRect().height / lineHeight),
      icon: center('.fb-part-run__icon'),
      chevron: center('.fb-part-run__chevron'),
    };
  });
}

test('centers the run line’s icon and chevron on the summary’s first line, wrapped or not, open or shut', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openToolRun(page);

  const line = thread(page).getByRole('button', { name: firstLine });
  const centered = { lines: 1, icon: 0, chevron: 0 };

  await shootLine(page, line, 'one-line');
  expect(await firstLineOffsets(line)).toEqual(centered);

  await line.click();
  await expect(line).toHaveAttribute('aria-expanded', 'true');
  expect(await firstLineOffsets(line)).toEqual(centered);

  await line.evaluate((toggle) => {
    toggle.style.width = '12rem';
  });

  await shootLine(page, line, 'wrapped');
  expect(await firstLineOffsets(line)).toEqual({ ...centered, lines: 2 });
});

async function startLiveRun(page: Page) {
  let release = () => {};

  const hold = new Promise<void>((resolve) => {
    release = resolve;
  });

  model.reset();

  model.respond(
    {
      toolCalls: [
        { id: 'live-1', name: 'read_page', input: { url: 'https://a.example.com/' } },
        { id: 'live-2', name: 'read_page', input: { url: 'https://b.example.com/' } },
      ],
    },
    { toolCalls: [{ id: 'live-3', name: 'run_command', input: { command: 'ls' } }] },
    { text: 'Found it.', hold },
  );

  expect((await page.request.post('/api/browser/reset')).ok()).toBe(true);

  await page.goto(`/collections/${chatsSlug}/create`);
  await fillComposer(page, 'Check both sites.');
  await composerInput(page).press('Enter');

  await expect(
    thread(page).locator('[data-part="run"][data-live] .fb-part-run__toggle'),
  ).toHaveText('Read 2 pages, ran a command');

  return release;
}

test('words the live line while the run streams, never "earlier steps"', async ({ page }) => {
  const release = await startLiveRun(page);

  await expect(thread(page).locator('[data-part="run"]')).not.toContainText(/earlier/i);
  await expect(
    thread(page).locator('[data-part="run"][data-live] .fb-tool-card--line:visible'),
  ).toHaveCount(2);

  release();

  await expect(thread(page).getByText('Found it.')).toBeVisible();
  await expect(
    thread(page).getByRole('button', { name: 'Read 2 pages, ran a command' }),
  ).toBeVisible();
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
  await expect(thread(page).locator('[data-part="tool"]:visible')).toHaveCount(2);
  await expect(thread(page).locator('[data-part="reasoning"]:visible')).toHaveCount(0);

  await pickOnAccount(page, 'Normal');
  await page.goto(chat);

  await expect(thread(page).locator('[data-part="run"]:visible').first()).toBeVisible();

  await pickOnAccount(page, 'Agent default');
  await page.goto(chat);

  await expect(thread(page).locator('[data-part="tool"]:visible')).toHaveCount(9);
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
  await expect(composer.getByText('Auto-approve')).toHaveCount(0);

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

  expect(controls.length).toBeGreaterThanOrEqual(3);
  expect((await footer.boundingBox())!.height, 'the controls sit on one row').toBeLessThanOrEqual(
    36,
  );

  for (const control of controls) {
    expect(contains(panel, (await control.boundingBox())!), await snippet(control)).toBe(true);
  }

  const items = await footer
    .locator(
      ':scope > div > :not(input[type="file"], .fb-composer__extras), :scope > div > .fb-composer__extras > *',
    )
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

  await openToolRun(page, { approval: false });

  const line = thread(page).getByRole('button', { name: firstLine });
  const steps = line.locator('xpath=..').locator('.fb-tool-card--line');

  const states = [
    ['folded', async () => {}],
    ['open', () => line.click()],
    ['step-open', () => steps.first().locator('.fb-tool-card__header').click()],
  ] as const;

  for (const [state, enter] of states) {
    await enter();

    for (const width of [375, 1280]) {
      await page.setViewportSize({ width, height: width === 375 ? 1400 : 1000 });

      for (const theme of ['light', 'dark']) {
        await page.evaluate(
          (value) => document.documentElement.setAttribute('data-theme', value),
          theme,
        );

        await page.mouse.move(0, 0);
        await line.scrollIntoViewIfNeeded();
        await page.screenshot({ path: path.join(shots!, `run-${state}-${width}-${theme}.png`) });
      }
    }
  }

  const release = await startLiveRun(page);

  await page.setViewportSize({ width: 1280, height: 900 });

  for (const theme of ['light', 'dark']) {
    await page.evaluate(
      (value) => document.documentElement.setAttribute('data-theme', value),
      theme,
    );

    await page.mouse.move(0, 0);
    await page.screenshot({ path: path.join(shots!, `streaming-1280-${theme}.png`) });
  }

  release();
  await expect(thread(page).getByText('Found it.')).toBeVisible();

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
