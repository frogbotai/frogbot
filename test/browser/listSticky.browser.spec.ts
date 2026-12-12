import { expect, type Locator, type Page, test } from '@playwright/test';

import { prepareView } from './__helpers/viewShots';
import { timezoneId } from './fixtures/crm/shared';

test.use({ timezoneId });

const preferenceKeys = ['collection-deals', 'collection-deals-view-list'];
const longList = '/collections/deals?limit=50&sort=name';
const groupedList = '/collections/deals?groupBy=stage&limit=100';

const tabs = (page: Page) => page.locator('main.collection-view .fb-view-tabs').first();
const controls = (page: Page) => page.locator('main.collection-view .view-controls').first();
const table = (page: Page) =>
  page.locator('.fb-list-grid > .table-wrap > .table-section__content > .table').first();

const thead = (page: Page) => table(page).locator('thead');
const rows = (page: Page) => page.locator('.fb-list-grid .table tbody tr');

const top = async (locator: Locator) => Math.round((await locator.boundingBox())?.y ?? Number.NaN);
const left = async (locator: Locator) => Math.round((await locator.boundingBox())?.x ?? Number.NaN);

async function resetPreferences(page: Page) {
  for (const key of preferenceKeys) await page.request.delete(`/api/payload-preferences/${key}`);
}

async function wheel(page: Page, on: Locator, deltaY: number) {
  const box = await on.boundingBox();

  if (!box) throw new Error('nothing to scroll over');

  await page.mouse.move(
    box.x + Math.min(box.width / 2, 240),
    box.y + Math.min(box.height / 2, 200),
  );

  await page.mouse.wheel(0, deltaY);
}

const topmostHeader = (cell: Locator) =>
  cell.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);

    return hit?.closest('th')?.id ?? null;
  });

test.beforeEach(async ({ page }) => {
  await prepareView(page);
  await resetPreferences(page);
});

test.afterEach(async ({ page }) => {
  await resetPreferences(page);
});

test('keeps the tabs, toolbar and column names in place while records scroll', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(longList);
  await expect(rows(page)).toHaveCount(50);

  const before = {
    controls: await top(controls(page)),
    head: await top(thead(page)),
    row: await top(rows(page).first()),
    tabs: await top(tabs(page)),
  };

  await wheel(page, table(page), 900);
  await expect.poll(() => table(page).evaluate((element) => element.scrollTop)).toBeGreaterThan(0);

  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  expect(await top(rows(page).first())).toBeLessThan(before.row);
  expect(await top(tabs(page))).toBe(before.tabs);
  expect(await top(controls(page))).toBe(before.controls);
  expect(await top(thead(page))).toBe(before.head);
  await expect(tabs(page)).toBeInViewport();
  await expect(controls(page)).toBeInViewport();
  await expect(page.locator('main.collection-view .page-controls').first()).toBeInViewport();
  expect(
    await page.evaluate(() => document.scrollingElement!.scrollHeight <= window.innerHeight),
  ).toBe(true);

  const stage = thead(page).locator('th[id="heading-stage"]');

  expect(await topmostHeader(stage)).toBe('heading-stage');
});

test('scrolls sideways under the frozen title, and the corner heading stays on top', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });

  await page.request.post('/api/payload-preferences/collection-deals-view-list', {
    data: { value: { widths: { amount: 800, company: 800, stage: 800 } } },
  });

  await page.goto(longList);
  await expect(rows(page)).toHaveCount(50);

  const title = thead(page).locator('th[id="heading-name"]');
  const startX = await left(title);
  const startY = await top(title);

  await table(page).evaluate((element) => element.scrollTo({ left: 900, top: 600 }));
  await expect(table(page)).toHaveAttribute('data-scrolled', '');

  expect(await left(title)).toBe(startX);
  expect(await top(title)).toBe(startY);
  expect(await topmostHeader(title)).toBe('heading-name');
  expect(await left(rows(page).nth(20).locator('td.cell-name'))).toBe(startX);
  expect(await table(page).evaluate((element) => getComputedStyle(element).overflowX)).toBe('auto');
});

test('a row reached with the keyboard lands below the column names', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(longList);
  await expect(rows(page)).toHaveCount(50);

  await table(page).evaluate((element) => element.scrollTo({ top: element.scrollHeight }));

  const link = rows(page).nth(2).locator('td.cell-name').getByRole('link');

  await link.focus();
  await expect(link).toBeFocused();
  await expect(link).toBeInViewport();

  const head = (await thead(page).boundingBox())!;

  expect(Math.round((await link.boundingBox())!.y)).toBeGreaterThanOrEqual(
    Math.round(head.y + head.height) - 1,
  );
});

test('with a record open in the panel, the controls and column names still stay', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(longList);
  await expect(rows(page)).toHaveCount(50);

  await rows(page).first().locator('td.cell-name').getByRole('link').click();

  await expect(page.locator('main.collection-view')).toHaveClass(
    /collection-view--panel-(open|overlay)/,
  );
  await expect(page.locator('.fb-record-panel')).toBeVisible();

  const controlsY = await top(controls(page));
  const headY = await top(thead(page));

  await wheel(page, table(page), 900);
  await expect.poll(() => table(page).evaluate((element) => element.scrollTop)).toBeGreaterThan(0);

  expect(await top(controls(page))).toBe(controlsY);
  expect(await top(thead(page))).toBe(headY);
  await expect(page.locator('.fb-record-panel')).toBeVisible();
});

test('a grouped list scrolls under the tabs and toolbar, and each group still scrolls sideways', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 640 });
  await page.goto(groupedList);
  await expect(page.locator('.fb-list-group').nth(1)).toBeVisible();

  const view = page.locator('main.collection-view .collection-view__view');
  const tabsY = await top(tabs(page));
  const controlsY = await top(controls(page));

  await wheel(page, view, 900);
  await expect.poll(() => view.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);

  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  expect(await top(tabs(page))).toBe(tabsY);
  expect(await top(controls(page))).toBe(controlsY);

  for (const scroller of await page.locator('.fb-list-group .table').all()) {
    expect(await scroller.evaluate((element) => getComputedStyle(element).overflowX)).toBe('auto');
  }

  await expect(page.locator('.fb-list-group__header').first()).toBeAttached();
});

test('on a phone the page scrolls as before and nothing pins', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(longList);
  await expect(rows(page).first()).toBeVisible();

  const view = page.locator('main.collection-view .collection-view__view');

  expect(await view.evaluate((element) => getComputedStyle(element).overflowY)).toBe('visible');

  const controlsY = await top(controls(page));

  await page.evaluate(() => window.scrollBy(0, 600));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  expect(await top(controls(page))).toBeLessThan(controlsY);
});
