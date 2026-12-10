import { expect, type Locator, type Page, test } from '@playwright/test';

import { timezoneId } from './fixtures/crm/shared';

test.use({ timezoneId });

const tasks = '/collections/tasks?limit=100';
const viewPreference = '/api/payload-preferences/collection-tasks-view-list';
const preferenceKeys = ['collection-tasks', 'collection-tasks-view-list'];

const rows = (page: Page) => page.locator('.fb-list-grid .table tbody tr');
const filterRows = (page: Page) => page.locator('.fb-filter-builder__row');
const filterRow = (page: Page, index: number) => filterRows(page).nth(index);

async function resetPreferences(page: Page) {
  for (const key of preferenceKeys) await page.request.delete(`/api/payload-preferences/${key}`);
}

async function choose(container: Locator, option: string) {
  await container.locator('.rs__control').click();
  await container.page().locator('.rs__option').getByText(option, { exact: true }).click();
}

async function openFilters(page: Page) {
  await page.goto(tasks);
  await expect(rows(page)).toHaveCount(await countTasks(page));
  await page.locator('#toggle-list-filters').click();
  await expect(page.locator('#fb-filter-builder')).toBeVisible();
}

const whereParam = (page: Page) => decodeURIComponent(new URL(page.url()).search);

async function countTasks(page: Page, query = '') {
  const response = await page.request.get(`/api/tasks?limit=1&depth=0&${query}`);
  const { totalDocs } = (await response.json()) as { totalDocs: number };

  return totalDocs;
}

const followUp = 'where[title][like]=Follow up';
const followUpOrCallBack =
  'where[or][0][title][like]=Follow up&where[or][1][title][like]=Call back';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await resetPreferences(page);
});

test.afterEach(async ({ page }) => {
  await resetPreferences(page);
});

test.describe('the filter builder', () => {
  test('opens one row with the field picker focused, and adds one row joined by "and"', async ({
    page,
  }) => {
    await openFilters(page);

    await expect(filterRows(page)).toHaveCount(1);
    await expect(filterRow(page, 0).locator('.fb-filter-builder__join')).toHaveText('Where');
    await expect(filterRow(page, 0).locator('.fb-filter-builder__field input')).toBeFocused();

    await page.locator('#fb-filter-add').click();

    await expect(filterRows(page)).toHaveCount(2);
    await expect(filterRow(page, 1).locator('.fb-filter-builder__join')).toHaveText('and');
  });

  test('leaves out a row without a value, then filters, joins with "and" and switches to "or"', async ({
    page,
  }) => {
    await openFilters(page);

    const first = filterRow(page, 0);

    await expect(first.locator('.fb-filter-builder__field .rs__single-value')).toHaveText('Title');
    await expect(first.locator('.fb-filter-builder__operator .rs__single-value')).toHaveText(
      'contains',
    );
    await expect(first.locator('.fb-filter-builder__value input')).toHaveAttribute(
      'placeholder',
      'Choose a value',
    );
    expect(whereParam(page)).not.toContain('where');
    await expect(rows(page)).toHaveCount(await countTasks(page));

    const followUps = await countTasks(page, followUp);

    expect(followUps).toBeGreaterThan(0);
    await first.locator('.fb-filter-builder__value input').fill('Follow up');
    await expect(rows(page)).toHaveCount(followUps);
    await expect(page.locator('#toggle-list-filters .btn__label')).toHaveAttribute(
      'data-count',
      '1',
    );

    await page.locator('#fb-filter-add').click();
    await expect(rows(page)).toHaveCount(followUps);

    await filterRow(page, 1).locator('.fb-filter-builder__value input').fill('Call back');
    await expect(page.locator('.fb-view-state__empty')).toBeVisible();
    expect(whereParam(page)).toContain('where[and]');

    await choose(filterRow(page, 1).locator('.fb-filter-builder__join'), 'or');

    await expect(rows(page)).toHaveCount(await countTasks(page, followUpOrCallBack));
    expect(whereParam(page)).toContain('where[or]');
    await expect(page.locator('#toggle-list-filters .btn__label')).toHaveAttribute(
      'data-count',
      '2',
    );
  });

  test('labels operators in words and keeps empty cells for "doesn\'t contain"', async ({
    page,
  }) => {
    await openFilters(page);

    const first = filterRow(page, 0);

    await choose(first.locator('.fb-filter-builder__field'), 'Status');
    await first.locator('.fb-filter-builder__operator .rs__control').click();

    const operators = page.locator('.rs__option');

    await expect(operators).toHaveText([
      'is',
      'is not',
      'is any of',
      'is none of',
      'is empty',
      'is not empty',
    ]);

    await page.keyboard.press('Escape');

    await choose(first.locator('.fb-filter-builder__field'), 'Notes');
    await choose(first.locator('.fb-filter-builder__operator'), "doesn't contain");
    await first.locator('.fb-filter-builder__value input').fill('anything');

    await expect.poll(() => whereParam(page)).toContain('not_like');
    const withAnything = await countTasks(page, 'where[notes][like]=anything');

    await expect(rows(page)).toHaveCount((await countTasks(page)) - withAnything);

    await choose(first.locator('.fb-filter-builder__operator'), 'contains');
    await expect(page.locator('.fb-view-state__empty')).toBeVisible();
  });

  test('fits a phone screen', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openFilters(page);

    await page.locator('#fb-filter-add').click();
    await expect(filterRows(page)).toHaveCount(2);

    const builder = await page.locator('#fb-filter-builder').boundingBox();
    const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);

    expect(builder!.x).toBeGreaterThanOrEqual(0);
    expect(builder!.x + builder!.width).toBeLessThanOrEqual(390);
    expect(scrollWidth).toBeLessThanOrEqual(390);

    await filterRow(page, 0).locator('.fb-filter-builder__value input').fill('Follow up');
    await expect(rows(page)).toHaveCount(await countTasks(page, followUp));
  });
});

test.describe('a config change reaches a user with a stored setup', () => {
  const resetView = (page: Page) => page.locator('#reset-view-button');

  test('keeps a stored sort saved before fingerprints, and resets it from the toolbar', async ({
    page,
  }) => {
    await page.request.post(viewPreference, { data: { value: { sort: '-dueDate' } } });

    await page.goto('/collections/tasks');
    await expect(page).toHaveURL(/sort=-dueDate/);
    await expect(resetView(page)).toBeVisible();

    await resetView(page).click();

    await expect(page).not.toHaveURL(/sort=-dueDate/);
    await expect(resetView(page)).toBeHidden();
  });

  test('drops a stored sort whose config fingerprint no longer matches', async ({ page }) => {
    await page.request.post(viewPreference, {
      data: { value: { base: { sort: '00000000' }, sort: '-dueDate' } },
    });

    await page.goto('/collections/tasks');
    await expect(rows(page).first()).toBeVisible();
    await expect(page).not.toHaveURL(/sort=-dueDate/);
    await expect(resetView(page)).toBeHidden();
  });

  test('shows "Reset view" in the phone toolbar\'s View options', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.request.post(viewPreference, { data: { value: { sort: '-dueDate' } } });

    await page.goto('/collections/tasks');
    await page.locator('#view-options').click();
    await expect(resetView(page)).toBeInViewport();

    await resetView(page).click();
    await expect(resetView(page)).toBeHidden();
  });
});
