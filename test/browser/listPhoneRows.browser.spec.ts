import { expect, type Page, test } from '@playwright/test';

import { prepareView } from './__helpers/viewShots';
import { timezoneId } from './fixtures/crm/shared';

test.use({ hasTouch: true, timezoneId, viewport: { height: 844, width: 390 } });

const viewPreference = '/api/payload-preferences/collection-deals-view-list';
const list = '/collections/deals?limit=20';

const grid = (page: Page) => page.locator('main.collection-view .fb-list-grid');
const rows = (page: Page) => grid(page).locator('.table tbody > tr');

async function reset(page: Page) {
  for (const key of ['collection-deals', 'collection-deals-view-list']) {
    await page.request.delete(`/api/payload-preferences/${key}`);
  }
}

async function storedPreference(page: Page): Promise<Record<string, unknown>> {
  const response = await page.request.get(viewPreference);

  return response.ok() ? ((await response.json()) as { value: Record<string, unknown> }).value : {};
}

async function longPress(page: Page, x: number, y: number) {
  const cdp = await page.context().newCDPSession(page);

  await cdp.send('Input.dispatchTouchEvent', { touchPoints: [{ x, y }], type: 'touchStart' });
  await expect(grid(page).locator('.cell-_select input:checked')).toHaveCount(1);
  await cdp.send('Input.dispatchTouchEvent', { touchPoints: [], type: 'touchEnd' });
}

let errors: string[];

test.beforeEach(async ({ page }) => {
  errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await prepareView(page);
  await reset(page);
});

test.afterEach(async ({ page }) => {
  await reset(page);
  expect(errors).toEqual([]);
});

test('a phone shows each record as a two-line row, with no sideways scroll', async ({ page }) => {
  await page.goto(list);
  await expect(rows(page).first()).toBeVisible();

  await expect(grid(page).locator('.table thead')).toBeHidden();

  const first = rows(page).first();
  const title = first.locator('td[data-title-cell]');
  const titleBox = await title.boundingBox();
  const rowBox = await first.boundingBox();
  const meta = first.locator('td[data-title-cell] + td');
  const metaBox = await meta.boundingBox();

  expect(titleBox && rowBox && metaBox).toBeTruthy();

  for (const box of await rows(page).evaluateAll((all) =>
    all.map((row) => row.getBoundingClientRect().height),
  )) {
    expect(box).toBeLessThanOrEqual(72);
  }

  expect(metaBox!.y).toBeGreaterThanOrEqual(titleBox!.y + titleBox!.height - 1);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);
});

test('tapping a row opens the record, and a long press selects it instead', async ({ page }) => {
  await page.goto(list);
  await expect(rows(page).nth(1)).toBeVisible();

  const second = await rows(page).nth(1).boundingBox();

  await longPress(page, second!.x + second!.width - 40, second!.y + second!.height / 2);
  await expect(page.getByText('1 selected')).toBeVisible();
  await expect(page).not.toHaveURL(/record=/);

  await grid(page).locator('.cell-_select input:checked').click();
  await expect(grid(page).locator('.cell-_select input:checked')).toHaveCount(0);

  await rows(page)
    .first()
    .tap({ position: { x: 300, y: 30 } });

  await expect(page).toHaveURL(/record=/);
});

test('the Row height menu switches phones back to the table, saved per view', async ({ page }) => {
  await page.goto(list);
  await expect(rows(page).first()).toBeVisible();

  await page.getByRole('button', { name: /Row height/ }).click();
  await page.getByRole('menuitemradio', { name: 'Table' }).click();

  await expect(grid(page).locator('.table thead').first()).toBeVisible();
  await expect.poll(async () => (await storedPreference(page)).phoneLayout).toBe('table');

  await page.reload();
  await expect(grid(page).locator('.table thead').first()).toBeVisible();

  await page.getByRole('button', { name: /Row height/ }).click();
  await page.getByRole('menuitemradio', { name: 'Rows' }).click();

  await expect(grid(page).locator('.table thead')).toBeHidden();
  await expect.poll(async () => (await storedPreference(page)).phoneLayout).toBeUndefined();
});

test('the phone choices stay out of the Row height menu on a wide screen', async ({ page }) => {
  await page.setViewportSize({ height: 900, width: 1280 });
  await page.goto(list);
  await expect(rows(page).first()).toBeVisible();

  await page.getByRole('button', { name: /Row height/ }).click();
  await expect(page.getByRole('menuitemradio', { name: 'Compact' })).toBeVisible();
  await expect(page.getByText('On phones')).toBeHidden();
});
