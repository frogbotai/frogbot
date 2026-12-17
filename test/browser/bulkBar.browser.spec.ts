import { expect, type Locator, type Page, test } from '@playwright/test';

import { timesheetsSlug } from './fixtures/question/shared';

let problems: string[];

test.beforeEach(async ({ page }) => {
  problems = [];
  page.on('pageerror', (error) => problems.push(error.message));

  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(message.text());
  });

  await page.route('**/favicon.ico', (route) => route.fulfill({ status: 204 }));
  expect((await page.request.post('/api/browser/reset')).ok()).toBe(true);

  for (const title of ['Design review', 'Client call', 'Write spec', 'Fix login bug']) {
    const response = await page.request.post(`/api/${timesheetsSlug}?draft=true`, {
      data: { title },
    });

    expect(response.ok(), await response.text()).toBe(true);
  }
});

test.afterEach(() => {
  expect(problems).toEqual([]);
});

const rows = (page: Page) => page.locator('main.collection-view tbody tr');

async function openList(page: Page) {
  await page.goto(`/collections/${timesheetsSlug}/list`);
  await expect(rows(page)).toHaveCount(4);
}

const check = (row: Locator) => row.locator('.cell-_select input[type="checkbox"]');

async function select(page: Page, count: number) {
  if (!(await check(rows(page).first()).isVisible())) {
    const title = await rows(page).first().locator('td[data-phone-title]').boundingBox();

    await page.mouse.move((title?.x ?? 0) + 8, (title?.y ?? 0) + 8);
    await page.mouse.down();
    await expect(check(rows(page).first())).toBeChecked();
    await page.mouse.up();
  }

  for (let index = 0; index < count; index += 1) await check(rows(page).nth(index)).check();

  const bar = page.getByRole('toolbar', { name: `${count} selected` });

  await expect(bar).toBeVisible();

  return bar;
}

const mask = (button: Locator) =>
  button.evaluate(
    (element) => getComputedStyle(element.querySelector('.btn__label')!, '::before').maskImage,
  );

const firstButtonName = (bar: Locator) =>
  bar.getByRole('button').first().getAttribute('aria-label');

const middle = (locator: Locator) =>
  locator.evaluate((element) => {
    const { height, top } = element.getBoundingClientRect();

    return top + height / 2;
  });

async function expectChecksAlignedWithTitles(page: Page) {
  for (const row of await rows(page).all()) {
    const title = row.locator('td[data-phone-title]').locator('a, span').first();
    const lineMiddle = await title.evaluate((element) => {
      const line = element.getClientRects()[0];

      return line.top + line.height / 2;
    });

    expect(Math.abs((await middle(check(row))) - lineMiddle)).toBeLessThanOrEqual(1.5);
  }
}

test('desktop: every bulk action shows its icon and its word, and Delete is red', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openList(page);
  await expectChecksAlignedWithTitles(page);

  const bar = await select(page, 2);

  for (const name of ['Edit', 'Publish', 'Unpublish', 'Delete']) {
    const button = bar.getByRole('button', { name, exact: true });

    await expect(button, name).toBeVisible();
    await expect(button, name).toHaveText(name);
    expect(await mask(button), name).toContain('data:image/svg+xml');
  }

  const publish = await mask(bar.getByRole('button', { name: 'Publish', exact: true }));

  expect(publish).toContain(encodeURIComponent('M8 12.5L10.5 15L16 9'));
  expect(await mask(bar.getByRole('button', { name: 'Unpublish', exact: true }))).toContain(
    encodeURIComponent('M4.92893 4.92893L19.0711 19.0711'),
  );

  expect(await firstButtonName(bar)).toBe('Clear selection');
  await expect(bar.getByRole('button', { name: 'Clear selection' })).toHaveText('');
  await expect(bar.getByRole('button', { name: /Select all/ })).toHaveText('Select all 4');
  await expect(bar.getByRole('button', { name: 'More actions' })).toHaveCount(0);
  await expect(bar.locator('kbd')).toHaveText('Esc');

  const color = (name: string) =>
    bar
      .getByRole('button', { name, exact: true })
      .evaluate((element) => getComputedStyle(element).color);

  expect(await color('Delete')).not.toEqual(await color('Edit'));
  await expectChecksAlignedWithTitles(page);
});

test('phone: Edit and Delete stay as named icons, the rest go into More actions', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await openList(page);

  await expect(rows(page).nth(2).locator('td[data-phone-meta]').first()).toBeVisible();

  const before = await rows(page).nth(2).boundingBox();
  const bar = await select(page, 2);
  const after = await rows(page).nth(2).boundingBox();

  expect({ height: after?.height, y: after?.y }).toEqual({ height: before?.height, y: before?.y });
  await expectChecksAlignedWithTitles(page);

  const barBox = await bar.boundingBox();

  expect((barBox?.x ?? 0) + (barBox?.width ?? 0)).toBeLessThanOrEqual(375);

  expect(await firstButtonName(bar)).toBe('Clear selection');
  await expect(bar.locator('kbd')).toBeHidden();

  for (const name of ['Edit', 'Delete', 'Clear selection']) {
    const button = bar.getByRole('button', { name, exact: true });
    const box = await button.boundingBox();

    await expect(button, name).toBeVisible();
    expect(box && box.x + box.width, name).toBeLessThanOrEqual(375);
    expect(box?.width, name).toBeLessThanOrEqual(40);
  }

  const more = bar.getByRole('button', { name: 'More actions' });
  const moreBox = await more.boundingBox();

  await expect(more).toHaveText('More actions');
  expect((moreBox?.x ?? 0) + (moreBox?.width ?? 0)).toBeLessThanOrEqual(375);

  for (const name of ['Publish', 'Unpublish']) {
    await expect(bar.getByRole('button', { name, exact: true }), name).toBeHidden();
  }

  await bar.getByRole('button', { name: 'More actions' }).click();

  const menu = page.locator('.popup__content');

  await expect(menu).toContainText('More actions');
  await expect(menu.getByRole('menuitem')).toHaveText([/Select all/, 'Publish', 'Unpublish']);
  await expect(menu.locator('.fb-bulk-selection__menu-icon')).toHaveCount(3);
  await menu.getByRole('menuitem', { name: 'Publish', exact: true }).click();

  await expect(page.getByRole('dialog', { name: 'Confirm publish' })).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(bar).toBeVisible();

  await bar.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Confirm deletion' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(bar).toBeVisible();
  await expectChecksAlignedWithTitles(page);
});
