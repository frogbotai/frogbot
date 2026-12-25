import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, type Locator, type Page, test } from '@playwright/test';

import { prepareView, shootView } from './__helpers/viewShots';
import { timezoneId } from './fixtures/crm/shared';

test.use({ timezoneId });

const preferenceKeys = ['collection-deals', 'collection-deals-view-list'];
const viewPreference = '/api/payload-preferences/collection-deals-view-list';
const plainList = '/collections/deals?limit=10';
const shots = path.join(path.dirname(fileURLToPath(import.meta.url)), 'test-results', 'list-grid');

const header = (page: Page, column: string) =>
  page.locator(`.fb-list-grid .table thead th[id="heading-${column}"]`).first();

const cells = (page: Page, column: string) =>
  page.locator(
    `.fb-list-grid .table :is(th[id="heading-${column}"], td.cell-${column}, tfoot [data-column="${column}"])`,
  );

const handle = (page: Page, column: string) =>
  header(page, column).locator('.fb-list-grid__resize');

const width = async (locator: Locator) =>
  Math.round((await locator.boundingBox())?.width ?? Number.NaN);

const cleanups: (() => Promise<unknown>)[] = [];

async function resetPreferences(page: Page) {
  for (const key of [...preferenceKeys, 'collection-contacts-view-list']) {
    await page.request.delete(`/api/payload-preferences/${key}`);
  }
}

async function savePreference(page: Page, value: Record<string, unknown>) {
  await page.request.post(viewPreference, { data: { value } });
}

async function storedPreference(page: Page): Promise<Record<string, unknown>> {
  const response = await page.request.get(viewPreference);

  return response.ok() ? ((await response.json()) as { value: Record<string, unknown> }).value : {};
}

async function drag(page: Page, column: string, by: number) {
  const box = await handle(page, column).boundingBox();

  if (!box) throw new Error(`no resize handle on ${column}`);

  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;

  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + by / 2, y, { steps: 4 });
  await page.mouse.move(x + by, y, { steps: 4 });
  await page.mouse.up();
}

const background = (locator: Locator) =>
  locator.evaluate((element) => getComputedStyle(element).backgroundColor);

const opaque = (color: string) =>
  !/rgba\(.*,\s*0(\.\d+)?\)$/.test(color) && color !== 'transparent';

async function cornerPixels(row: Locator, selectors: string[]): Promise<number[][]> {
  const image = (await row.screenshot({ animations: 'disabled', scale: 'css' })).toString('base64');

  return row.evaluate(
    async (element, { png, cells }) => {
      const bitmap = await createImageBitmap(
        await (await fetch(`data:image/png;base64,${png}`)).blob(),
      );

      const canvas = document.createElement('canvas');

      canvas.width = bitmap.width;
      canvas.height = bitmap.height;

      const context = canvas.getContext('2d')!;

      context.drawImage(bitmap, 0, 0);

      const origin = element.getBoundingClientRect();

      return cells.map((selector) => {
        const box = element.querySelector(selector)!.getBoundingClientRect();
        const x = Math.round(box.right - origin.left - 4);
        const y = Math.round(box.bottom - origin.top - 4);

        return [...context.getImageData(x, y, 1, 1).data.slice(0, 3)];
      });
    },
    { cells: selectors, png: image },
  );
}

const near = (a: number[], b: number[]) =>
  a.every((channel, index) => Math.abs(channel - b[index]) <= 2);

async function swipeLeft(page: Page, on: Locator) {
  const box = await on.boundingBox();

  if (!box) throw new Error('nothing to swipe on');

  const session = await page.context().newCDPSession(page);
  const y = Math.round(box.y + box.height / 2);
  const touch = (type: 'touchEnd' | 'touchMove' | 'touchStart', x: number) =>
    session.send('Input.dispatchTouchEvent', {
      touchPoints: type === 'touchEnd' ? [] : [{ x, y }],
      type,
    });

  await touch('touchStart', 300);

  for (let x = 290; x >= 60; x -= 10) await touch('touchMove', x);

  await touch('touchEnd', 60);
}

async function rowHeight(page: Page) {
  const box = await page.locator('.fb-list-grid .table tbody tr').first().boundingBox();

  return Math.round(box?.height ?? Number.NaN);
}

test.beforeEach(async ({ page }) => {
  await prepareView(page);
  await resetPreferences(page);
});

test.afterEach(async ({ page }) => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();

  await resetPreferences(page);
});

test('drags a column edge, steps it with the arrow keys, and keeps it after reload', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(plainList);
  await expect(page.locator('.fb-list-grid tbody tr')).toHaveCount(10);

  const before = await width(header(page, 'company'));

  await drag(page, 'company', 120);

  const dragged = await width(header(page, 'company'));

  expect(dragged).toBeGreaterThan(before + 100);
  expect(dragged).toBeLessThan(before + 140);

  for (const cell of await cells(page, 'company').all()) expect(await width(cell)).toBe(dragged);

  await expect
    .poll(async () => (await storedPreference(page)).widths)
    .toEqual({ company: dragged });

  await handle(page, 'company').focus();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => width(header(page, 'company'))).toBe(dragged + 16);
  await expect(handle(page, 'company')).toBeFocused();
  await expect(handle(page, 'company')).toHaveAttribute('aria-valuenow', String(dragged + 16));
  await expect
    .poll(async () => (await storedPreference(page)).widths)
    .toEqual({ company: dragged + 16 });

  const html = await (await page.request.get(plainList)).text();

  expect(html).toContain(`[class~="cell-company"]){width:${dragged + 16}px`);

  await page.reload();
  expect(await width(header(page, 'company'))).toBe(dragged + 16);
});

test('clamps a drag to 60 pixels and keeps the sort and filters it was saved beside', async ({
  page,
}) => {
  await page.goto('/collections/deals?limit=50&sort=name&where[stage][equals]=lead');
  await expect(page.locator('.fb-list-grid tbody tr').first()).toBeVisible();

  await drag(page, 'stage', -400);
  expect(await width(header(page, 'stage'))).toBe(60);

  await expect.poll(async () => (await storedPreference(page)).widths).toEqual({ stage: 60 });

  const stored = await storedPreference(page);

  expect(stored).toMatchObject({ sort: 'name', where: { stage: { equals: 'lead' } } });
  expect(stored).not.toHaveProperty('limit');

  await page.goto('/collections/deals?limit=10&sort=-name');
  await expect(page.locator('.fb-list-grid tbody tr').first()).toBeVisible();
  expect(await width(header(page, 'stage'))).toBe(60);
  expect((await storedPreference(page)).widths).toEqual({ stage: 60 });
});

test('reaches the resize handle with Tab from a sortable header', async ({ page }) => {
  await page.goto(plainList);
  await header(page, 'name').getByRole('button').first().focus();
  await page.keyboard.press('Tab');
  await expect(handle(page, 'name')).toBeFocused();
});

test('another user keeps their own widths', async ({ browser, page }) => {
  const other = {
    email: 'grid-other@example.com',
    name: 'Grid Other',
    password: 'grid-other-password',
  };

  const created = await page.request.post('/api/users', { data: other });
  const { doc } = (await created.json()) as { doc: { id: number | string } };

  cleanups.push(() => page.request.delete(`/api/users/${doc.id}`));
  await savePreference(page, { widths: { company: 400 } });

  const context = await browser.newContext({
    baseURL: test.info().project.use.baseURL,
    storageState: { cookies: [], origins: [] },
  });

  cleanups.push(() => context.close());

  const otherPage = await context.newPage();

  await otherPage.request.post('/api/users/login', { data: other });
  await otherPage.goto(plainList);
  await expect(otherPage.locator('.fb-list-grid tbody tr').first()).toBeVisible();
  await expect(otherPage.locator('.fb-list-grid style', { hasText: '400px' })).toHaveCount(0);
  expect(await width(header(otherPage, 'company'))).not.toBe(400);

  await page.goto(plainList);
  expect(await width(header(page, 'company'))).toBe(400);
});

test('gives a resized column one width in every group table and the summary', async ({ page }) => {
  await savePreference(page, { widths: { amount: 260 } });
  await page.goto('/collections/deals?groupBy=stage');
  await expect(page.locator('.fb-list-group').first()).toBeVisible();
  await expect(page.locator('tfoot.fb-list-summary')).toBeVisible();

  const tables = page.locator('.fb-list-grid .table table');

  expect(await tables.count()).toBeGreaterThan(1);

  const amounts = cells(page, 'amount');

  expect(await amounts.count()).toBeGreaterThan(await tables.count());

  for (const cell of await amounts.all()) expect(await width(cell)).toBe(260);

  expect(await width(page.locator('tfoot.fb-list-summary [data-column="amount"]'))).toBe(260);
});

test('lines up every group table and the summary without any resize', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/collections/deals?groupBy=stage');
  await expect(page.locator('tfoot.fb-list-summary')).toBeVisible();

  const tables = page.locator('.fb-list-grid .table table');

  expect(await tables.count()).toBeGreaterThan(2);

  const columns = await page
    .locator('.fb-list-grid .table thead')
    .first()
    .locator('th')
    .evaluateAll((headers) =>
      headers.map((header) => header.dataset.column ?? header.id.replace(/^heading-/, '')),
    );

  expect(columns).toEqual(expect.arrayContaining(['company', 'amount']));

  for (const column of columns.filter((name) => !name.startsWith('_'))) {
    const boxes = await page
      .locator(`.fb-list-grid .table thead th[id="heading-${column}"]`)
      .evaluateAll((headers) =>
        headers.map((header) => {
          const box = header.getBoundingClientRect();

          return [Math.round(box.left), Math.round(box.width)];
        }),
      );

    expect(boxes, column).toHaveLength(await tables.count());
    expect(new Set(boxes.map((box) => box.join(':'))).size, column).toBe(1);
  }

  const amount = header(page, 'amount');
  const sum = page.locator('tfoot.fb-list-summary [data-column="amount"]');

  expect(Math.round((await sum.boundingBox())?.x ?? 0)).toBe(
    Math.round((await amount.boundingBox())?.x ?? -1),
  );
  expect(await width(sum)).toBe(await width(amount));
});

async function topLine(row: Locator, xs: number[]): Promise<boolean[]> {
  const box = await row.boundingBox();

  if (!box) throw new Error('no row to read');

  const page = row.page();
  const y = Math.round(box.y) - 2;
  const image = await page.screenshot({
    animations: 'disabled',
    clip: { height: 5, width: page.viewportSize()!.width, x: 0, y },
    scale: 'css',
  });

  return page.evaluate(
    async ({ png, points }) => {
      const bitmap = await createImageBitmap(
        await (await fetch(`data:image/png;base64,${png}`)).blob(),
      );

      const canvas = document.createElement('canvas');

      canvas.width = bitmap.width;
      canvas.height = bitmap.height;

      const context = canvas.getContext('2d')!;

      context.drawImage(bitmap, 0, 0);

      return points.map((x) => {
        const strip = [0, 1, 2, 3, 4].map((dy) => [
          ...context.getImageData(Math.round(x), dy, 1, 1).data.slice(0, 3),
        ]);

        const [top, , , , bottom] = strip;

        return strip.some((pixel) =>
          pixel.some(
            (channel, i) => Math.abs(channel - top[i]) > 8 && Math.abs(channel - bottom[i]) > 8,
          ),
        );
      });
    },
    { png: image.toString('base64'), points: xs },
  );
}

async function linesReachTheEdge(page: Page) {
  const table = page.locator('.fb-list-grid .table table').first();
  const lastCell = page.locator('.fb-list-grid .table tbody tr').first().locator('> td').last();
  const tableBox = (await table.boundingBox())!;
  const cellBox = (await lastCell.boundingBox())!;
  const viewRight = Math.min(tableBox.x + tableBox.width, page.viewportSize()!.width);
  const xs = [cellBox.x + cellBox.width / 2, viewRight - 12];
  const rows = page.locator(
    '.fb-list-grid .table :is(tbody > tr:not(:first-child), tfoot.fb-list-summary > tr)',
  );

  const lines: Record<string, boolean[]> = {};

  for (let index = 0; index < (await rows.count()); index++) {
    lines[`row ${index}`] = await topLine(rows.nth(index), xs);
  }

  return lines;
}

test('the line above the summary spans the list like the dividers between records', async ({
  page,
}) => {
  await page.setViewportSize({ width: 2400, height: 900 });

  for (const limit of [1, 3]) {
    await page.goto(`/collections/deals?limit=${limit}`);
    await expect(page.locator('.fb-list-grid .table tbody tr')).toHaveCount(limit);
    await expect(page.locator('tfoot.fb-list-summary')).toBeVisible();
    expect(Object.values(await linesReachTheEdge(page)), `limit ${limit}`).toEqual(
      Array(limit).fill([true, true]),
    );
  }

  await page.setViewportSize({ width: 900, height: 900 });
  await page.goto('/collections/deals?limit=3');
  await expect(page.locator('tfoot.fb-list-summary')).toBeVisible();

  await page
    .locator('.fb-list-grid .table')
    .first()
    .evaluate((table) => {
      table.scrollLeft = table.scrollWidth;
    });

  expect(Object.values(await linesReachTheEdge(page))).toEqual(Array(3).fill([true, true]));
});

test('the line under the last record spans the list when no add row sits between', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1520, height: 860 });
  await page.goto('/collections/audit-logs?limit=3');
  await expect(page.locator('.fb-list-grid .table tbody tr')).toHaveCount(3);
  await expect(page.locator('tfoot.fb-list-add')).toHaveCount(0);
  await expect(page.locator('tfoot.fb-list-summary')).toBeVisible();
  expect(Object.values(await linesReachTheEdge(page))).toEqual(Array(3).fill([true, true]));
});

test('freezes the selection and title columns while the grid scrolls sideways', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await savePreference(page, { widths: { company: 800, stage: 800, amount: 800 } });
  await page.goto(plainList);

  const scroller = page.locator('.fb-list-grid .table').first();
  const select = header(page, '_select');
  const title = header(page, 'name');
  const row = page.locator('.fb-list-grid tbody tr').first();
  const titleCell = row.locator('td.cell-name');
  const left = async (locator: Locator) => Math.round((await locator.boundingBox())?.x ?? 0);

  const startTitle = await left(title);
  const startSelect = await left(select);

  await scroller.evaluate((element) => element.scrollBy({ left: 900 }));
  await expect(scroller).toHaveAttribute('data-scrolled', '');

  expect(await left(title)).toBe(startTitle);
  expect(await left(titleCell)).toBe(startTitle);
  expect(await left(select)).toBe(startSelect);
  expect(await left(title)).toBe(
    startSelect + (await width(select)) + (await width(header(page, '_dragHandle'))),
  );

  expect(opaque(await background(titleCell))).toBe(true);

  const resting = await background(titleCell);

  await titleCell.hover();
  await expect.poll(() => background(titleCell)).not.toBe(resting);
  expect(opaque(await background(titleCell))).toBe(true);

  await row.locator('td.cell-_select input[type="checkbox"]').check();
  await page.mouse.move(0, 0);

  const selected = await background(titleCell);

  expect(opaque(selected)).toBe(true);
  expect(selected).not.toBe(resting);
});

test('on a phone set to Table, the title scrolls, the header swipes, and Row height is in View options', async ({
  browser,
}) => {
  const context = await browser.newContext({
    baseURL: test.info().project.use.baseURL,
    hasTouch: true,
    isMobile: true,
    storageState: test.info().project.use.storageState,
    viewport: { width: 390, height: 844 },
  });

  cleanups.push(() => context.close());

  const page = await context.newPage();

  await savePreference(page, { phoneLayout: 'table' });
  await page.goto(plainList);

  const scroller = page.locator('.fb-list-grid .table').first();
  const title = header(page, 'name');
  const startTitle = Math.round((await title.boundingBox())?.x ?? 0);
  const touchAction = (locator: Locator) =>
    locator.evaluate((element) => getComputedStyle(element).touchAction);

  expect(await touchAction(handle(page, 'company'))).toBe('none');
  expect(await touchAction(header(page, 'company'))).toBe('auto');

  await swipeLeft(page, header(page, 'stage'));

  await expect.poll(() => scroller.evaluate((element) => element.scrollLeft)).toBeGreaterThan(50);
  expect(Math.round((await title.boundingBox())?.x ?? 0)).toBeLessThan(startTitle);

  await page.locator('#view-options').click();

  await expect(page.getByRole('menuitemradio', { name: 'Default' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
});

test('on a phone the toolbar is one short row, and search opens across it', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(plainList);

  const tools = page.locator('.fb-phone-tools');

  await expect(tools).toBeVisible();
  expect((await page.locator('.view-controls').boundingBox())!.height).toBeLessThanOrEqual(45);
  await expect(page.locator('#toggle-row-height, #toggle-display')).toHaveCount(0);

  await tools.getByRole('button', { name: 'Search' }).click();

  const search = page.locator('.fb-phone-tools__search input');

  await expect(search).toBeFocused();
  expect((await page.locator('.fb-phone-tools__search').boundingBox())!.width).toBeGreaterThan(300);

  await search.blur();
  await expect(tools.getByRole('button', { name: 'Search' })).toBeVisible();
  await expect(tools.getByRole('button', { name: 'View options' })).toBeVisible();
});

test('switches row height, keeps it after reload, and Reset to default clears it with widths', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(plainList);
  await expect(page.locator('.fb-list-grid tbody tr')).toHaveCount(10);

  const initial = 36;

  expect(await rowHeight(page)).toBe(initial);

  for (const [option, height] of [
    ['Compact', 32],
    ['Tall', 56],
    ['Default', initial],
  ] as const) {
    await page.locator('#toggle-display').click();
    await page.getByRole('menuitemradio', { name: option }).click();
    await page.keyboard.press('Escape');

    await expect
      .poll(async () => Math.abs((await rowHeight(page)) - height))
      .toBeLessThanOrEqual(1);
  }

  await page.locator('#toggle-display').click();
  await page.getByRole('menuitemradio', { name: 'Tall' }).click();
  await page.keyboard.press('Escape');
  await drag(page, 'company', 80);
  await expect.poll(async () => (await storedPreference(page)).rowHeight).toBe('tall');
  await expect
    .poll(async () => Object.keys((await storedPreference(page)).widths ?? {}))
    .toEqual(['company']);

  const resized = await width(header(page, 'company'));

  await page.reload();
  expect(await rowHeight(page)).toBe(56);
  expect(await width(header(page, 'company'))).toBe(resized);

  await page.locator('.list-controls').getByRole('button', { name: 'More options' }).click();

  await page.getByRole('menuitem', { name: 'Reset to default' }).click();
  await expect(page.locator('.fb-list-grid')).toHaveAttribute('data-row-height', 'default');
  await expect.poll(async () => Math.abs((await rowHeight(page)) - initial)).toBeLessThanOrEqual(1);
  await expect(page.locator('.fb-list-grid style', { hasText: `${resized}px` })).toHaveCount(0);
});

test('shoots resized, frozen, tall and compact lists in light and dark', async ({ page }) => {
  test.setTimeout(90_000);

  const errors: string[] = [];

  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });

  page.on('response', (response) => {
    if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`);
  });

  await page.request.post('/api/payload-preferences/collection-contacts-view-list', {
    data: { value: { rowHeight: 'tall', widths: { name: 240, email: 320 } } },
  });

  await savePreference(page, { rowHeight: 'compact', widths: { amount: 200 } });

  const views = [
    { name: 'contacts-tall-scrolled', path: '/collections/contacts', scroll: 260 },
    { name: 'deals-grouped-compact', path: '/collections/deals?groupBy=stage', scroll: 0 },
  ];

  for (const view of views) {
    await page.goto(view.path);

    await shootView(page, view.name, {
      path: shots,
      prepare: async (shot) => {
        await shot
          .locator('.fb-list-grid .table')
          .first()
          .evaluate((element, left) => element.scrollTo({ left }), view.scroll);
      },
      waitFor: '.fb-list-grid tbody tr',
    });
  }

  expect(errors).toEqual([]);
});

const isPreferenceWrite = (request: {
  method: () => string;
  url: () => string;
  headers: () => Record<string, string>;
}) =>
  request.method() === 'POST' &&
  (request.url().endsWith(viewPreference) || 'next-action' in request.headers());

test('a width save in flight keeps a sort the URL saved meanwhile', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/collections/deals?limit=10&sort=name');
  await expect(page.locator('.fb-list-grid tbody tr')).toHaveCount(10);
  await expect.poll(async () => (await storedPreference(page)).sort).toBe('name');

  let release = () => {};

  const held = new Promise<void>((resolve) => (release = resolve));
  let posted = false;

  await page.route('**/*', async (route) => {
    if (!posted && isPreferenceWrite(route.request())) {
      posted = true;
      await held;
    }

    await route.continue();
  });

  cleanups.push(() => page.unrouteAll({ behavior: 'ignoreErrors' }));

  await drag(page, 'company', 80);
  await expect.poll(() => posted).toBe(true);
  await header(page, 'amount').getByRole('button').first().click();
  await expect(page).toHaveURL(/sort=-amount/);
  await expect.poll(async () => (await storedPreference(page)).sort).toBe('-amount');

  release();

  await expect
    .poll(async () => Object.keys((await storedPreference(page)).widths ?? {}))
    .toEqual(['company']);
  expect((await storedPreference(page)).sort).toBe('-amount');
});

test('a failed preference save never erases the saved sort, filters and summary', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });

  const saved = {
    sort: '-amount',
    summary: { amount: 'avg' },
    where: { stage: { equals: 'lead' } },
  };

  await savePreference(page, saved);
  await page.goto('/collections/deals');
  await expect(page.locator('.fb-list-grid tbody tr').first()).toBeVisible();

  let failed = false;

  await page.route('**/*', async (route) => {
    if (route.request().method() === 'GET' && route.request().url().endsWith(viewPreference)) {
      await route.fulfill({ json: { errors: [{ message: 'boom' }] }, status: 500 });

      return;
    }

    if (!failed && isPreferenceWrite(route.request())) {
      failed = true;
      await route.fulfill({ body: 'boom', status: 500 });

      return;
    }

    await route.continue();
  });

  cleanups.push(() => page.unrouteAll({ behavior: 'ignoreErrors' }));

  await drag(page, 'company', 80);
  await expect.poll(() => failed).toBe(true);
  const afterFailure = await storedPreference(page);

  expect(afterFailure).toMatchObject(saved);
  expect(afterFailure.widths).toBeUndefined();

  await drag(page, 'company', 40);

  await expect
    .poll(async () => Object.keys((await storedPreference(page)).widths ?? {}))
    .toEqual(['company']);
  expect(await storedPreference(page)).toMatchObject(saved);
});

test.describe('tasks columns', () => {
  const tasksKeys = ['collection-tasks', 'collection-tasks-view-list'];
  const long = `Fit ${'a very long task title that keeps going '.repeat(8)}`.slice(0, 300);
  const priorityWidths = (page: Page) =>
    page
      .locator('.fb-list-grid .table thead th[id="heading-priority"]')
      .evaluateAll((headers) => headers.map((th) => Math.round(th.getBoundingClientRect().width)));

  test.beforeEach(async ({ page }) => {
    for (const key of tasksKeys) await page.request.delete(`/api/payload-preferences/${key}`);

    const response = await page.request.post('/api/tasks', {
      data: { priority: 'high', title: long },
    });

    const { doc } = (await response.json()) as { doc: { id: number } };

    cleanups.push(() => page.request.delete(`/api/tasks/${doc.id}`));
  });

  test.afterEach('leaves the list, which would save its grouping again', async ({ page }) => {
    await page.goto('about:blank');

    for (const key of tasksKeys) await page.request.delete(`/api/payload-preferences/${key}`);
  });

  test('fits the default columns at 1600, fades the edge when they overflow', async ({ page }) => {
    await page.request.post('/api/payload-preferences/collection-tasks-view-list', {
      data: { value: { phoneLayout: 'table' } },
    });

    await page.setViewportSize({ width: 1600, height: 900 });
    await page.goto('/collections/tasks?limit=10');

    const scroller = page.locator('.fb-list-grid .table').first();

    await expect(page.locator('.fb-list-grid tbody tr').first()).toBeVisible();
    expect(await scroller.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
      true,
    );
    await expect(scroller).toHaveAttribute('data-scroll-end', '');

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(scroller).not.toHaveAttribute('data-scroll-end', '');
    expect(await scroller.evaluate((element) => getComputedStyle(element).maskImage)).not.toBe(
      'none',
    );

    await scroller.evaluate((element) => element.scrollTo({ left: element.scrollWidth }));
    await expect(scroller).toHaveAttribute('data-scroll-end', '');
  });

  test('a 300 character title stays on one line and ends in an ellipsis', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`/collections/tasks?search=${encodeURIComponent(long.slice(0, 40))}`);

    const row = page.locator('.fb-list-grid tbody tr', { hasText: long.slice(0, 40) });
    const link = row.locator('td.cell-title a');

    await expect(row).toHaveCount(1);
    expect(Math.round((await row.boundingBox())?.height ?? 0)).toBe(36);
    expect(await link.evaluate((element) => getComputedStyle(element).textOverflow)).toBe(
      'ellipsis',
    );
    expect(await link.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
    expect(
      await width(page.locator('.fb-list-grid thead th[id="heading-title"]')),
    ).toBeLessThanOrEqual(480);
  });

  test('draws a blue row strip in the blue the option pill uses, not the brand green', async ({
    page,
  }) => {
    await page.goto('/collections/tasks');

    const row = page.locator('.fb-list-grid tbody tr[data-row-color="blue"]').first();

    await expect(row).toBeVisible();

    const colors = await row.evaluate((element) => {
      const resolve = (token: string) => {
        const probe = document.createElement('span');

        probe.style.backgroundColor = `var(${token})`;
        element.closest('.fb-list-grid')!.append(probe);

        const color = getComputedStyle(probe).backgroundColor;

        probe.remove();

        return color;
      };

      return {
        blue: resolve('--special-multiplayer-blue'),
        brand: resolve('--color-border-selected-strong'),
        strip: getComputedStyle(element.firstElementChild!, '::before').backgroundColor,
      };
    });

    expect(colors.blue).not.toBe(colors.brand);
    expect(colors.strip).toBe(colors.blue);
  });

  test('a deal name wider than its column ends in an ellipsis', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    await page.goto('/collections/tasks');

    const deals = page.locator('.fb-list-grid tbody td.cell-deal .relationship-cell');

    await expect(deals.filter({ hasText: 'Harbor & Pine wholesale portal' }).first()).toBeVisible();

    const overflowing = await deals.evaluateAll((elements) =>
      elements
        .filter((element) => element.scrollWidth > element.clientWidth + 1)
        .map((element) => getComputedStyle(element).textOverflow),
    );

    expect(overflowing.length).toBeGreaterThan(0);
    expect(new Set(overflowing)).toEqual(new Set(['ellipsis']));
  });

  test('Tall keeps the done check beside the title and every header label inside its column', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    await page.goto('/collections/tasks');

    await expect(
      page.locator('.fb-list-grid tbody .fb-list-done:not(:empty)').first(),
    ).toBeVisible();

    await page.locator('#toggle-display').click();
    await page.getByRole('menuitemradio', { name: 'Tall' }).click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.fb-list-grid')).toHaveAttribute('data-row-height', 'tall');

    const rows = await page.locator('.fb-list-grid tbody tr').evaluateAll((elements) =>
      elements.map((row) => {
        const done = row.querySelector('.fb-list-done:not(:empty)');
        const title = done?.parentElement?.querySelector(
          ':scope > :is(a, span, button):not(.fb-list-done, .fb-cell-pencil)',
        );

        const range = document.createRange();

        if (title) range.selectNodeContents(title);

        const line = title ? range.getClientRects()[0] : undefined;
        const check = done?.getBoundingClientRect();

        return {
          beside: check && line ? Math.round(check.right) <= Math.round(line.left) : undefined,
          height: Math.round(row.getBoundingClientRect().height),
          offset:
            check && line
              ? Math.round(Math.abs(check.top + check.height / 2 - (line.top + line.height / 2)))
              : undefined,
        };
      }),
    );

    const checked = rows.filter((row) => row.beside !== undefined);

    expect(checked.length).toBeGreaterThan(5);

    for (const row of rows) expect(row.height).toBeLessThanOrEqual(57);

    for (const row of checked) {
      expect(row.beside).toBe(true);
      expect(row.offset).toBeLessThanOrEqual(3);
    }

    const spills = await page
      .locator('.fb-list-grid thead tr')
      .first()
      .locator('th:has(.sort-column__label)')
      .evaluateAll((headers) =>
        headers
          .filter((th) => {
            const label = th.querySelector('.sort-column__label')!.getBoundingClientRect();
            const edge =
              th.getBoundingClientRect().right - parseFloat(getComputedStyle(th).paddingRight);

            return label.right > edge + 1;
          })
          .map((th) => th.textContent?.trim()),
      );

    expect(spills).toEqual([]);
  });

  test('a row open in the panel draws one tint across its frozen and plain cells', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    await page.goto(`/collections/tasks?search=${encodeURIComponent(long.slice(0, 40))}`);

    const row = page.locator('.fb-list-grid tbody tr', { hasText: long.slice(0, 40) });

    await row.locator('td.cell-title').getByRole('link').first().click();
    await expect(row).toHaveAttribute('data-selected', '');
    await expect(page.locator('.fb-record-panel')).toBeVisible();
    await page.mouse.move(5, 890);

    const [frozen, plain] = await cornerPixels(row, ['td.cell-_select', 'td.cell-status']);

    expect(near(frozen, plain), `frozen ${frozen} vs plain ${plain}`).toBe(true);
  });

  test('a checked row open in the panel keeps the checked background', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    await page.goto('/collections/tasks?limit=10');

    const rows = page.locator('.fb-list-grid tbody tr');

    await expect(rows.nth(3)).toBeVisible();

    const [open, other] = [rows.nth(0), rows.nth(2)];

    await open.locator('td.cell-title').getByRole('link').first().click();
    await expect(open).toHaveAttribute('data-selected', '');
    await open.locator('.select-row input').check();
    await other.locator('.select-row input').check();
    await page.mouse.move(5, 890);

    const cellsOf = ['td.cell-_select', 'td.cell-status'];
    const [checkedFrozen, checkedPlain] = await cornerPixels(other, cellsOf);
    const [openFrozen, openPlain] = await cornerPixels(open, cellsOf);

    expect(near(checkedFrozen, checkedPlain)).toBe(true);
    expect(near(openFrozen, openPlain), `frozen ${openFrozen} vs plain ${openPlain}`).toBe(true);
    expect(near(openFrozen, checkedFrozen), `open ${openFrozen} vs checked ${checkedFrozen}`).toBe(
      true,
    );
  });

  test('marks rows with the priority color, and grouping keeps the column widths', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`/collections/tasks?search=${encodeURIComponent(long.slice(0, 40))}`);

    const row = page.locator('.fb-list-grid tbody tr', { hasText: long.slice(0, 40) });

    await expect(row).toHaveAttribute('data-row-color', 'red');

    const pill = await row
      .locator('td')
      .first()
      .evaluate((element) => {
        const style = getComputedStyle(element, '::before');

        return { background: style.backgroundColor, content: style.content };
      });

    expect(pill.content).not.toBe('none');
    expect(opaque(pill.background)).toBe(true);

    const flat = await priorityWidths(page);

    await page.goto('/collections/tasks?groupBy=status');
    await expect(page.locator('.fb-list-group').first()).toBeVisible();

    const grouped = await priorityWidths(page);

    expect(grouped.length).toBeGreaterThan(1);
    expect(new Set(grouped)).toEqual(new Set(flat));
  });
});

test('a day-only date near midnight keeps its stored day in every zone, with no hydration error', async ({
  page,
}) => {
  const name = 'Late-evening renewal';
  const created = await page.request.post('/api/deals', {
    data: { closeDate: '2027-03-10T02:30:00.000Z', name },
  });

  const id = ((await created.json()) as { doc: { id: number } }).doc.id;

  cleanups.push(() => page.request.delete(`/api/deals/${id}`));
  await page.context().clearCookies({ name: 'frogbot-tz' });

  const hydration: string[] = [];

  page.on('console', (message) => {
    if (message.type() === 'error' && /hydrat|#418|#425/i.test(message.text())) {
      hydration.push(message.text());
    }
  });

  page.on('pageerror', (error) => {
    if (/hydrat|#418|#425/i.test(error.message)) hydration.push(error.message);
  });

  const path = `/collections/deals?where[name][equals]=${encodeURIComponent(name)}`;

  await page.goto(path);

  await expect(page.locator('td.cell-closeDate time').first()).toHaveText(
    new Date().getFullYear() === 2027 ? 'Mar 10' : 'Mar 10, 2027',
  );

  await expect
    .poll(async () => (await page.context().cookies()).find((c) => c.name === 'frogbot-tz')?.value)
    .toBe(timezoneId);

  expect(hydration).toEqual([]);
});
