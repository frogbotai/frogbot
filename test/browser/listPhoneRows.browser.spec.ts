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
  await expect(page.getByRole('toolbar', { name: '1 selected' })).toBeVisible();
  await expect(page).not.toHaveURL(/record=/);

  await grid(page).locator('.cell-_select input:checked').click();
  await expect(grid(page).locator('.cell-_select input:checked')).toHaveCount(0);

  await rows(page)
    .first()
    .tap({ position: { x: 300, y: 30 } });

  await expect(page).toHaveURL(/record=/);
});

test('in select mode every title still starts at the same x, clear of its checkbox', async ({
  page,
}) => {
  for (const key of ['collection-tasks', 'collection-tasks-view-list']) {
    await page.request.delete(`/api/payload-preferences/${key}`);
  }

  await page.goto('/collections/tasks');
  await expect(rows(page).nth(5)).toBeVisible();

  const first = (await rows(page).first().boundingBox())!;

  await longPress(page, first.x + 150, first.y + first.height / 2);

  const titles = await rows(page).evaluateAll((all) =>
    all.slice(0, 10).map((row) => {
      const title = row.querySelector('td[data-phone-title]')!;
      const text = title.querySelector(
        ':scope > :is(a, span, button):not(.fb-list-done, .fb-cell-pencil)',
      )!;

      return {
        box: Math.round(row.querySelector('td.cell-_select')!.getBoundingClientRect().right),
        start: Math.round(title.getBoundingClientRect().left),
        text: Math.round(text.getBoundingClientRect().left),
      };
    }),
  );

  const lefts = titles.map((title) => title.text);

  expect(Math.max(...lefts) - Math.min(...lefts)).toBeLessThanOrEqual(1);

  for (const title of titles) expect(title.box).toBeLessThanOrEqual(title.start);
});

const checked = (page: Page) => grid(page).locator('.cell-_select input:checked');

async function rowPoint(page: Page, index: number) {
  const box = (await rows(page).nth(index).boundingBox())!;

  return { x: box.x + box.width - 40, y: box.y + box.height / 2 };
}

test('a long press that ends by sliding away leaves the next tap working', async ({ page }) => {
  await page.goto(list);
  await expect(rows(page).nth(2)).toBeVisible();

  const first = await rowPoint(page, 0);
  const cdp = await page.context().newCDPSession(page);

  await cdp.send('Input.dispatchTouchEvent', { touchPoints: [first], type: 'touchStart' });
  await expect(checked(page)).toHaveCount(1);

  await cdp.send('Input.dispatchTouchEvent', {
    touchPoints: [{ x: first.x, y: first.y - 40 }],
    type: 'touchMove',
  });

  await cdp.send('Input.dispatchTouchEvent', { touchPoints: [], type: 'touchEnd' });

  const third = await rowPoint(page, 2);

  await page.touchscreen.tap(third.x, third.y);
  await expect(checked(page)).toHaveCount(2);
  await expect(page).not.toHaveURL(/record=/);
});

test('a long press the browser cancels leaves the next checkbox tap working', async ({ page }) => {
  await page.goto(list);
  await expect(rows(page).nth(2)).toBeVisible();

  const first = await rowPoint(page, 0);
  const cdp = await page.context().newCDPSession(page);

  await cdp.send('Input.dispatchTouchEvent', { touchPoints: [first], type: 'touchStart' });
  await expect(checked(page)).toHaveCount(1);
  await cdp.send('Input.dispatchTouchEvent', { touchPoints: [], type: 'touchCancel' });

  await checked(page).first().tap();
  await expect(checked(page)).toHaveCount(0);
});

test('at exactly 768px the list is still the table, with its title frozen', async ({ page }) => {
  await page.setViewportSize({ height: 1024, width: 768 });
  await page.goto(list);
  await expect(rows(page).first()).toBeVisible();
  await expect(grid(page).locator('.table thead').first()).toBeVisible();
  await expect(
    rows(page).first().locator('td:not(.cell-_select):not(.cell-_dragHandle)').first(),
  ).toHaveCSS('position', 'sticky');
  await expect(page.locator('.collection-view--list')).toHaveCSS('margin-bottom', '0px');
});

test('line 2 shows a value in full while the line has room, and ends one that does not fit with an ellipsis', async ({
  page,
}) => {
  await page.goto(list);

  const first = rows(page).first();

  await expect(first.locator('td[data-phone-meta="1"]')).toBeVisible();

  const set = (texts: string[]) =>
    first.evaluate((row, values) => {
      const cells = Array.from(row.querySelectorAll<HTMLElement>('td[data-phone-meta]'));

      cells.forEach((cell, index) => {
        cell.textContent = values[index] ?? 'A';
      });

      const cell = cells[0];

      return {
        cut: cell.scrollWidth > cell.clientWidth,
        ellipsis: getComputedStyle(cell).textOverflow,
        rowHeight: row.getBoundingClientRect().height,
      };
    }, texts);

  expect(await set(['Website relaunch plan'])).toMatchObject({ cut: false });
  expect(await set(['x'.repeat(200)])).toMatchObject({ cut: true, ellipsis: 'ellipsis' });
  expect((await set(['x'.repeat(200)])).rowHeight).toBeLessThanOrEqual(72);
});

test('View options switches phones back to the table, saved per view', async ({ page }) => {
  await page.goto(list);
  await expect(rows(page).first()).toBeVisible();

  await page.locator('#view-options').click();
  await page.getByRole('menuitemradio', { name: 'Table' }).click();

  await expect(grid(page).locator('.table thead').first()).toBeVisible();
  await expect.poll(async () => (await storedPreference(page)).phoneLayout).toBe('table');

  await page.reload();
  await expect(grid(page).locator('.table thead').first()).toBeVisible();

  await page.locator('#view-options').click();
  await page.getByRole('menuitemradio', { name: 'Rows' }).click();

  await expect(grid(page).locator('.table thead')).toBeHidden();
  await expect.poll(async () => (await storedPreference(page)).phoneLayout).toBeUndefined();
});

test('the phone choices stay out of the Display menu on a wide screen', async ({ page }) => {
  await page.setViewportSize({ height: 900, width: 1280 });
  await page.goto(list);
  await expect(rows(page).first()).toBeVisible();

  await page.locator('#toggle-display').click();
  await expect(page.getByRole('menuitemradio', { name: 'Compact' })).toBeVisible();
  await expect(page.getByText('On phones')).toBeHidden();
});
