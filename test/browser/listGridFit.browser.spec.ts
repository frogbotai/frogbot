import { expect, type Locator, type Page, test } from '@playwright/test';

import { prepareView } from './__helpers/viewShots';
import { longTitle, timezoneId } from './fixtures/crm/shared';

test.use({ timezoneId });

const preferenceKeys = ['collection-deals', 'collection-deals-view-list'];
const viewPreference = '/api/payload-preferences/collection-deals-view-list';
const withoutLong = `where[name][not_equals]=${encodeURIComponent(longTitle('Long name deal'))}`;

const header = (page: Page, column: string) =>
  page.locator(`.fb-list-grid .table thead th[id="heading-${column}"]`).first();

const headers = (page: Page, column: string) =>
  page.locator(`.fb-list-grid .table thead th[id="heading-${column}"]`);

const handle = (page: Page, column: string) =>
  header(page, column).locator('.fb-list-grid__resize');

const width = async (locator: Locator) =>
  Math.round((await locator.boundingBox())?.width ?? Number.NaN);

async function storedWidths(page: Page): Promise<Record<string, number> | undefined> {
  const response = await page.request.get(viewPreference);

  return response.ok()
    ? ((await response.json()) as { value: { widths?: Record<string, number> } }).value.widths
    : undefined;
}

const clipped = (page: Page, column: string) =>
  page
    .locator(`.fb-list-grid .table :is(th[id="heading-${column}"], td.cell-${column})`)
    .evaluateAll((cells) =>
      cells.flatMap((cell) => {
        const edge = cell.getBoundingClientRect();
        const cut = Array.from(cell.querySelectorAll<HTMLElement>('*')).some((element) => {
          const style = getComputedStyle(element);
          const box = element.getBoundingClientRect();

          if (style.position === 'absolute' || box.width === 0) return false;

          return (
            box.right > edge.right + 0.5 ||
            (style.overflowX !== 'visible' && element.scrollWidth > element.clientWidth)
          );
        });

        return cut || cell.scrollWidth > cell.clientWidth
          ? [cell.textContent?.trim().slice(0, 40) ?? '']
          : [];
      }),
    );

async function fit(page: Page, column: string) {
  const before = await width(header(page, column));

  await handle(page, column).dblclick();

  return before;
}

test.beforeEach(async ({ page }) => {
  await prepareView(page);

  for (const key of preferenceKeys) await page.request.delete(`/api/payload-preferences/${key}`);
});

test.afterEach(async ({ page }) => {
  for (const key of preferenceKeys) await page.request.delete(`/api/payload-preferences/${key}`);
});

test('double-clicking a divider fits its column to the widest value, below the fold too, and nothing else', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 700 });
  await page.goto(`/collections/deals?limit=100&sort=name&${withoutLong}`);
  await expect(page.locator('.fb-list-grid tbody tr').nth(40)).toBeAttached();

  const lastName = page.locator('.fb-list-grid tbody td.cell-name').last();

  await expect(lastName).toBeVisible();
  await expect(lastName).not.toBeInViewport();

  await lastName.locator('a').evaluate((link) => {
    link.textContent = 'A deal name written far wider than any other name on the page';
  });

  expect(await clipped(page, 'name')).not.toEqual([]);

  const company = await width(header(page, 'company'));
  const requests: string[] = [];

  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/collections/deals') {
      requests.push(`${request.method()} ${request.url()} ${request.postData() ?? ''}`);
    }
  });

  await fit(page, 'name');

  const fitted = await width(header(page, 'name'));

  expect(await clipped(page, 'name')).toEqual([]);
  await expect.poll(async () => (await storedWidths(page))?.name).toBe(fitted);
  expect(await width(header(page, 'company'))).toBe(company);
  expect(await storedWidths(page)).toEqual({ name: fitted });
  expect(page.url()).toContain('sort=name');
  await expect(page.getByRole('menu')).toHaveCount(0);
  expect(requests.length).toBeGreaterThan(0);
  expect(requests.every((request) => request.includes('frogbot-patch-preference'))).toBe(true);

  await lastName.scrollIntoViewIfNeeded();
  expect(await clipped(page, 'name')).toEqual([]);

  await handle(page, 'name').focus();
  await page.keyboard.press('ArrowLeft');
  await expect.poll(() => width(header(page, 'name'))).toBe(fitted - 16);
  expect(await clipped(page, 'name')).not.toEqual([]);
});

test.describe('with a wide company on the last row', () => {
  const companyName = 'Breakit company with a name wider than the other companies';
  const created: string[] = [];

  test.afterEach(async ({ page }) => {
    for (const path of created.splice(0).reverse()) await page.request.delete(path);
  });

  test('a relationship value below the fold, never scrolled to, still fits after the fit', async ({
    page,
  }) => {
    const company = await page.request.post('/api/companies', { data: { name: companyName } });
    const companyId = ((await company.json()) as { doc: { id: string } }).doc.id;

    created.push(`/api/companies/${companyId}`);

    const deal = await page.request.post('/api/deals', {
      data: { name: 'zzzz breakit last deal', company: companyId, stage: 'lead' },
    });

    created.push(`/api/deals/${((await deal.json()) as { doc: { id: string } }).doc.id}`);

    await page.setViewportSize({ width: 1440, height: 700 });
    await page.goto(`/collections/deals?limit=100&sort=name&where[company][not_equals]=9`);
    await expect(page.locator('.fb-list-grid tbody tr').nth(40)).toBeAttached();
    await expect(
      page.locator('.fb-list-grid tbody td.cell-company .fb-relationship-cell').first(),
    ).not.toHaveText('');

    const last = page.locator('.fb-list-grid tbody tr', { hasText: 'zzzz breakit last deal' });
    const value = last.locator('td.cell-company .fb-relationship-cell');

    await expect(last).not.toBeInViewport();
    await expect(value.locator('.fb-relationship-cell__shimmer')).toHaveCount(1);
    await handle(page, 'company').dblclick();
    await expect.poll(async () => (await storedWidths(page))?.company).toBeDefined();

    await last.scrollIntoViewIfNeeded();
    await expect(value).toHaveText(companyName);
    expect(await clipped(page, 'company')).toEqual([]);
  });
});

test('a value wider than 800 stops at 800, and fitting again without it shrinks the column', async ({
  page,
}) => {
  await page.goto('/collections/deals?limit=100&sort=name');

  await expect(
    page.locator('.fb-list-grid tbody td.cell-name', { hasText: 'Long name deal' }),
  ).toBeVisible();

  await fit(page, 'name');
  await expect.poll(() => width(header(page, 'name'))).toBe(800);
  await expect.poll(async () => (await storedWidths(page))?.name).toBe(800);

  await page.goto(`/collections/deals?limit=100&sort=name&${withoutLong}`);
  await expect(page.locator('.fb-list-grid tbody tr').first()).toBeVisible();
  expect(await width(header(page, 'name'))).toBe(800);

  await fit(page, 'name');

  const shrunk = await width(header(page, 'name'));

  expect(shrunk).toBeLessThan(400);
  expect(await clipped(page, 'name')).toEqual([]);
  await expect.poll(async () => (await storedWidths(page))?.name).toBe(shrunk);

  await page.reload();
  await expect(page.locator('.fb-list-grid tbody tr').first()).toBeVisible();
  expect(await width(header(page, 'name'))).toBe(shrunk);
});

test('a narrow column fits its whole header, controls included', async ({ page }) => {
  await page.goto('/collections/deals?limit=10&sort=name');
  await expect(page.locator('.fb-list-grid tbody tr').first()).toBeVisible();

  const box = await handle(page, 'stage').boundingBox();

  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await page.mouse.down();
  await page.mouse.move(box!.x - 400, box!.y + box!.height / 2, { steps: 4 });
  await page.mouse.up();
  await expect.poll(() => width(header(page, 'stage'))).toBe(60);
  expect(await clipped(page, 'stage')).not.toEqual([]);

  await fit(page, 'stage');
  await expect.poll(() => width(header(page, 'stage'))).toBeGreaterThan(60);
  expect(await clipped(page, 'stage')).toEqual([]);
});

test('fitting a column fits its summary total too', async ({ page }) => {
  await page.goto('/collections/deals?limit=10');

  const total = page.locator('tfoot.fb-list-summary [data-column="amount"]');

  await expect(total.locator('.fb-list-summary__value')).toHaveText(/\$/);
  await expect(page.locator('.fb-list-grid tbody tr')).toHaveCount(10);

  await fit(page, 'amount');
  await expect.poll(async () => (await storedWidths(page))?.amount).toBeDefined();

  const clippedTotal = await total
    .locator('.fb-list-summary__value')
    .evaluate((value) => value.scrollWidth > value.clientWidth);

  expect(clippedTotal).toBe(false);
  expect(await clipped(page, 'amount')).toEqual([]);
});

test('one double-click fits the column in every group table alike', async ({ page }) => {
  await page.goto('/collections/deals?groupBy=stage');
  await expect(page.locator('.fb-list-group').first()).toBeVisible();
  expect(await headers(page, 'amount').count()).toBeGreaterThan(1);

  await page
    .locator('.fb-list-grid tbody td.cell-amount')
    .last()
    .evaluate((cell) => {
      cell.insertAdjacentHTML(
        'beforeend',
        '<span class="fb-relationship-cell__shimmer" style="display:inline-block;width:700px"></span>',
      );
    });

  await fit(page, 'amount');
  await expect.poll(async () => (await storedWidths(page))?.amount).toBeDefined();

  const fitted = (await storedWidths(page))?.amount ?? 0;

  for (const cell of await headers(page, 'amount').all()) expect(await width(cell)).toBe(fitted);

  expect(fitted).toBeLessThan(300);
});

test('an empty list fits the header', async ({ page }) => {
  await page.goto('/collections/deals?where[name][equals]=nothing-matches-this');
  await expect(header(page, 'stage')).toBeVisible();
  await expect(page.locator('.fb-list-grid tbody td.cell-stage')).toHaveCount(0);

  await fit(page, 'stage');
  await expect.poll(async () => (await storedWidths(page))?.stage).toBeDefined();
  expect(await clipped(page, 'stage')).toEqual([]);
  expect(await width(header(page, 'stage'))).toBeLessThan(160);
});

test('Enter on the focused divider fits, arrows still step, and a drag still works after', async ({
  page,
}) => {
  await page.goto('/collections/deals?limit=10&sort=name');
  await expect(page.locator('.fb-list-grid tbody tr').first()).toBeVisible();

  const before = await width(header(page, 'stage'));

  await handle(page, 'stage').focus();
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await storedWidths(page))?.stage).toBeDefined();

  const fitted = (await storedWidths(page))?.stage ?? 0;

  expect(fitted).not.toBe(before);
  expect(await width(header(page, 'stage'))).toBe(fitted);
  expect(page.url()).toContain('sort=name');

  await page.keyboard.press('ArrowRight');
  await expect.poll(() => width(header(page, 'stage'))).toBe(fitted + 16);

  const box = await handle(page, 'stage').boundingBox();
  const x = box!.x + box!.width / 2;
  const y = box!.y + box!.height / 2;

  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 50, y, { steps: 4 });
  await page.mouse.move(x + 100, y, { steps: 4 });
  await page.mouse.up();

  const dragged = await width(header(page, 'stage'));

  expect(dragged).toBeGreaterThan(fitted + 16 + 80);
  await expect.poll(async () => (await storedWidths(page))?.stage).toBe(dragged);
});
