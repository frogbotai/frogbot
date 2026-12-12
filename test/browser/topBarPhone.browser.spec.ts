import { expect, type Locator, type Page, test } from '@playwright/test';

import { composerInput } from './__helpers/composer';
import { agentSlug, chatsSlug, tasksSlug } from './fixtures/question/shared';

const chatTitle = 'Quarterly enterprise refund requests and customer support follow-up planning';
const taskTitle = 'Prepare the quarterly enterprise launch notes and customer support handover';

test.setTimeout(120_000);

test.use({ viewport: { width: 375, height: 667 } });

test.beforeEach(async ({ page }) => {
  expect((await page.request.post('/api/browser/reset')).ok()).toBe(true);
});

test.afterEach(async ({ page }) => {
  expect((await page.request.post('/api/browser/reset')).ok()).toBe(true);
});

const bounds = (locator: Locator) =>
  locator.evaluate((element) => {
    const { left, right, top, bottom, width } = element.getBoundingClientRect();

    return { left, right, top, bottom, width };
  });

async function expectPhoneTopBar(page: Page, title: string) {
  const stepNav = page.locator('.app-header__step-nav');
  const leaf = stepNav.locator(':scope > .step-nav__last');
  const ancestors = stepNav.locator(':scope > :not(.step-nav__last)');
  const toggle = page.locator('.app-header__sidebar-toggle');

  await expect(page.locator('.fb-nav-shell')).toHaveAttribute(
    'data-nav-state',
    'mobile-nav-closed',
  );
  await expect(leaf).toHaveText(title);
  await leaf.waitFor({ state: 'visible' });
  await toggle.waitFor({ state: 'visible' });
  await expect(page.locator('.fb-mobile-nav-toggle'), 'one sidebar control').toHaveCount(0);

  expect(await ancestors.count()).toBeGreaterThan(0);

  await expect.soft(leaf).toBeVisible();

  for (const ancestor of await ancestors.all()) {
    await expect.soft(ancestor).toBeHidden();
  }

  await expect.soft(leaf).toHaveCSS('max-width', 'none');

  const [leafBox, toggleBox, controlsRight, viewport] = await Promise.all([
    bounds(leaf),
    bounds(toggle),
    page.locator('.app-header__controls-wrapper').evaluate((element) => {
      const box = element.getBoundingClientRect();
      const paddingRight = parseFloat(getComputedStyle(element).paddingRight);

      return box.right - paddingRight;
    }),
    page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    })),
  ]);

  const sameRow = leafBox.top < toggleBox.bottom && leafBox.bottom > toggleBox.top;

  const availableWidth = Math.min(controlsRight, viewport.innerWidth) - toggleBox.right;

  expect.soft(sameRow, 'the toggle sits inline with the leaf label').toBe(true);
  expect
    .soft(leafBox.left, 'the toggle comes before the leaf label')
    .toBeGreaterThanOrEqual(toggleBox.right);
  expect.soft(viewport.scrollWidth).toBeLessThanOrEqual(viewport.innerWidth);
  expect
    .soft(availableWidth, 'the phone header has more than 160px for its label')
    .toBeGreaterThan(160);
  expect.soft(leafBox.width, 'the long leaf label uses more than 160px').toBeGreaterThan(160);
}

async function expectPhoneChatTopBar(page: Page, title: string) {
  const text = page.locator('.app-header__step-nav .fb-chat-title__text');
  const picker = page.locator('.app-header__step-nav .fb-agent-selector');
  const toggle = page.locator('.app-header__sidebar-toggle');

  await expect(page.locator('.fb-nav-shell')).toHaveAttribute(
    'data-nav-state',
    'mobile-nav-closed',
  );
  await expect(text).toHaveText(title);
  await expect(text).toBeVisible();
  await expect(picker).toBeVisible();
  await expect(picker.locator('.fb-composer-select__trigger-label')).toBeHidden();
  await expect(page.locator('.fb-mobile-nav-toggle'), 'one sidebar control').toHaveCount(0);

  const [textBox, pickerBox, toggleBox] = await Promise.all([
    bounds(text),
    bounds(picker),
    bounds(toggle),
  ]);

  expect
    .soft(pickerBox.left, 'the picker comes after the menu button')
    .toBeGreaterThanOrEqual(toggleBox.right);
  expect
    .soft(textBox.left, 'the title comes after the picker')
    .toBeGreaterThanOrEqual(pickerBox.right);
  expect.soft(textBox.width, 'the long title uses more than 160px').toBeGreaterThan(160);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
}

test('the phone chat top bar shows the agent avatar and the long thread title clear of the menu button', async ({
  page,
}) => {
  const response = await page.request.post(`/api/${chatsSlug}`, {
    data: { title: chatTitle, agent: agentSlug },
  });

  expect(response.ok()).toBe(true);

  const chatId = (await response.json()).doc.id as number | string;

  await page.goto(`/collections/${chatsSlug}/${chatId}`);
  await expect(composerInput(page)).toBeVisible();

  await expectPhoneChatTopBar(page, chatTitle);
});

test('the phone task edit top bar shows only the long task title clear of the menu button', async ({
  page,
}) => {
  const response = await page.request.post(`/api/${tasksSlug}`, {
    data: { title: taskTitle, status: 'backlog' },
  });

  expect(response.ok()).toBe(true);

  const taskId = (await response.json()).doc.id as number | string;

  await page.goto(`/collections/${tasksSlug}/${taskId}`);
  await expect(page.locator('#field-title')).toHaveValue(taskTitle);

  await expectPhoneTopBar(page, taskTitle);
});

test('the phone create-chat top bar keeps the home crumb clear of the menu button', async ({
  page,
}) => {
  await page.goto(`/collections/${chatsSlug}/create`);
  await expect(composerInput(page)).toBeVisible();
  await expect(page.locator('.fb-nav-shell')).toHaveAttribute(
    'data-nav-state',
    'mobile-nav-closed',
  );

  const home = page.locator('.app-header__step-nav .step-nav__first');
  const toggle = page.locator('.app-header__sidebar-toggle');

  await expect(page.locator('.app-header__step-nav .step-nav__item')).toHaveCount(1);
  await expect(home).toBeVisible();
  await expect(toggle).toBeVisible();
  await expect(page.locator('.fb-mobile-nav-toggle')).toHaveCount(0);

  const [homeBox, toggleBox] = await Promise.all([bounds(home), bounds(toggle)]);

  expect(homeBox.left).toBeGreaterThanOrEqual(toggleBox.right);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
});

test('an unbroken 80-character phone title uses ellipsis without sideways scrolling', async ({
  page,
}) => {
  const title = 'X'.repeat(80);
  const response = await page.request.post(`/api/${chatsSlug}`, {
    data: { title, agent: agentSlug },
  });

  expect(response.ok()).toBe(true);

  const chatId = (await response.json()).doc.id as number | string;

  await page.goto(`/collections/${chatsSlug}/${chatId}`);
  await expect(composerInput(page)).toBeVisible();
  await expectPhoneChatTopBar(page, title);

  const leaf = page.locator('.app-header__step-nav .fb-chat-title__text');

  await expect(leaf).toHaveCSS('text-overflow', 'ellipsis');
  await expect(leaf).toHaveCSS('overflow', 'hidden');
  await expect(leaf).toHaveCSS('white-space', 'nowrap');
  expect(await leaf.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
});

test('opening the phone menu restores the full trail without moving the page body', async ({
  page,
}) => {
  const response = await page.request.post(`/api/${tasksSlug}`, {
    data: { title: taskTitle, status: 'backlog' },
  });

  expect(response.ok()).toBe(true);

  const taskId = (await response.json()).doc.id as number | string;

  await page.goto(`/collections/${tasksSlug}/${taskId}`);
  await expect(page.locator('#field-title')).toHaveValue(taskTitle);
  await expectPhoneTopBar(page, taskTitle);

  const content = page.locator('.template-default__wrap');
  const closedBox = await bounds(content);
  const ancestors = page.locator('.app-header__step-nav > :not(.step-nav__last)');

  await page.locator('.app-header__sidebar-toggle').click();

  await expect(page.locator('.fb-nav-shell')).toHaveAttribute('data-nav-state', 'mobile-nav-open');

  await expect(page.locator('.app-header__controls-wrapper')).toHaveCSS('padding-left', '0px');
  await expect(page.locator('.step-nav__last')).toHaveCSS('max-width', 'none');

  for (const ancestor of await ancestors.all()) {
    await expect(ancestor).toBeVisible();
  }

  expect(await bounds(content)).toEqual(closedBox);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);

  await page.keyboard.press('Escape');
  await expectPhoneTopBar(page, taskTitle);

  expect(await bounds(content)).toEqual(closedBox);
});

test('the phone header toggle opens the drawer and the sidebar closes it', async ({ page }) => {
  await page.goto(`/collections/${chatsSlug}/create`);
  await expect(composerInput(page)).toBeVisible();

  const shell = page.locator('.fb-nav-shell');

  await expect(shell).toHaveAttribute('data-nav-state', 'mobile-nav-closed');

  const toggle = page.locator('.app-header__sidebar-toggle');

  await expect(toggle.locator('.lucide-sidebar-left-icon'), 'the sidebar icon').toBeVisible();
  await expect(toggle.locator('.icon--sidebar'), "Payload's own icon").toBeHidden();
  expect(await bounds(toggle.locator('.lucide-sidebar-left-icon'))).toMatchObject({ width: 20 });

  await toggle.click();
  await expect(shell).toHaveAttribute('data-nav-state', 'mobile-nav-open');
  await expect(page.locator('.fb-nav-backdrop')).toBeVisible();
  await expect(
    page.locator('button[aria-label="Close sidebar"] .lucide-sidebar-left-icon'),
  ).toBeVisible();

  await page.locator('button[aria-label="Close sidebar"]').click();
  await expect(shell).toHaveAttribute('data-nav-state', 'mobile-nav-closed');
  await expect(page.locator('.app-header__sidebar-toggle')).toBeVisible();

  await page.locator('.app-header__sidebar-toggle').click();
  await expect(shell).toHaveAttribute('data-nav-state', 'mobile-nav-open');

  await page.locator('.fb-nav-backdrop').click({ position: { x: 360, y: 400 } });
  await expect(shell).toHaveAttribute('data-nav-state', 'mobile-nav-closed');
});

test('resizing to 1280px restores the unchanged desktop trail', async ({ page }) => {
  const response = await page.request.post(`/api/${tasksSlug}`, {
    data: { title: taskTitle, status: 'backlog' },
  });

  expect(response.ok()).toBe(true);

  const taskId = (await response.json()).doc.id as number | string;

  await page.goto(`/collections/${tasksSlug}/${taskId}`);
  await expect(page.locator('#field-title')).toHaveValue(taskTitle);
  await expectPhoneTopBar(page, taskTitle);

  const trail = await page.locator('.app-header__step-nav > *').allTextContents();

  await page.setViewportSize({ width: 1280, height: 800 });

  await expect(page.locator('.fb-nav-shell')).toHaveAttribute(
    'data-nav-state',
    /desktop-nav-(open|closed)/,
  );

  await expect(page.locator('.fb-mobile-nav-toggle')).toHaveCount(0);
  await expect(page.locator('.app-header__sidebar-toggle')).toBeHidden();
  await expect(page.locator('.app-header__controls-wrapper')).toHaveCSS('padding-left', '0px');
  await expect(page.locator('.step-nav__last')).toHaveCSS('max-width', 'none');
  await expect(page.locator('.app-header__step-nav > *')).toHaveText(trail);

  for (const part of await page.locator('.app-header__step-nav > *').all()) {
    await expect(part).toBeVisible();
  }

  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(1280);

  await page.setViewportSize({ width: 375, height: 667 });

  await expectPhoneTopBar(page, taskTitle);
  await expect(page.locator('.app-header__step-nav > *')).toHaveText(trail);
});
