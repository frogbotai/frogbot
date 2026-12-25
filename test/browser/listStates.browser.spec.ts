import { expect, type Page, test } from '@playwright/test';

import { prepareView } from './__helpers/viewShots';
import { timezoneId } from './fixtures/crm/shared';

test.use({ timezoneId });

const tasks = '/collections/tasks';
const board = '/collections/tasks/board';
const preferenceKeys = [
  'collection-tasks',
  'collection-tasks-view-list',
  'collection-tasks-view-board',
];

const rows = (page: Page) => page.locator('.fb-list-grid .table tbody tr');

async function resetPreferences(page: Page) {
  for (const key of preferenceKeys) await page.request.delete(`/api/payload-preferences/${key}`);
}

async function holdListRequests(page: Page): Promise<() => void> {
  let release = () => undefined as void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });

  await page.route(
    (url) => url.pathname.startsWith('/collections/tasks'),
    async (route) => {
      if (route.request().headers().rsc === '1') await held;
      await route.fallback();
    },
  );

  return () => release();
}

test.beforeEach(async ({ page }) => {
  await prepareView(page);
  await resetPreferences(page);
});

test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await resetPreferences(page);
});

async function savedView(page: Page, value: Record<string, unknown>) {
  await page.request.post('/api/payload-preferences/collection-tasks-view-list', {
    data: { value },
  });
}

test('a sort that takes a while dims the rows and runs the bar, then clears', async ({ page }) => {
  await page.goto(tasks);
  await expect(rows(page).first()).toBeVisible();
  const release = await holdListRequests(page);
  await page.locator('#heading-title').hover();
  await page.getByRole('button', { name: 'Sort by Title Descending' }).click();

  await expect(page.locator('.fb-list-grid[data-pending]')).toBeVisible({ timeout: 1000 });
  await expect(page.locator('.fb-view-state__progress')).toBeVisible();
  await expect(page.locator('.fb-list-grid .table tbody')).toHaveCSS('opacity', '0.6');
  release();
  await expect(page.locator('.fb-list-grid[data-pending]')).toHaveCount(0, { timeout: 10_000 });
  await expect(page.locator('.fb-view-state__progress')).toHaveCount(0);
});

test('switching from Board to List shows skeleton rows under the list headers', async ({
  page,
}) => {
  await page.goto(board);
  await page.locator('.collection-view__view').waitFor();
  const release = await holdListRequests(page);
  await page.locator('.fb-view-tabs__tab', { hasText: 'List' }).click();

  const skeleton = page.locator('.fb-list-skeleton');

  await expect(skeleton.locator('tbody tr')).toHaveCount(8);
  await expect(skeleton.locator('thead th').first()).toHaveText('Title');
  await expect(page.locator('.fb-view-tabs__tab--active')).toHaveText('List');
  release();
  await expect(rows(page).first()).toBeVisible({ timeout: 10_000 });
  await expect(skeleton).toHaveCount(0);
});

test('a search with no match says so under the header, and Clear search brings rows back', async ({
  page,
}) => {
  await page.goto(`${tasks}?search=zzzq`);

  const empty = page.getByRole('status').filter({ hasText: 'No tasks match "zzzq"' });

  await expect(empty).toBeVisible();
  await expect(page.locator('.fb-list-grid thead th#heading-title')).toBeVisible();
  await empty.getByRole('button', { name: 'Clear search' }).click();
  await expect(rows(page).first()).toBeVisible();
  await expect(page).not.toHaveURL(/search=zzzq/);
});

test('filters with no match list the filters, and Clear filters brings rows back', async ({
  page,
}) => {
  await page.goto(`${tasks}?where[or][0][and][0][title][equals]=nothing-here`);

  const empty = page.getByRole('status').filter({ hasText: 'No tasks match these filters' });

  await expect(empty).toContainText('Title is nothing-here');
  await empty.getByRole('button', { name: 'Clear filters' }).click();
  await expect(rows(page).first()).toBeVisible();
});

test('a collection with no records says so and offers a new one', async ({ page }) => {
  await page.request.delete('/api/comments?where[id][exists]=true');
  await page.goto('/collections/comments');

  const empty = page.getByRole('status').filter({ hasText: 'No comments yet' });

  await expect(empty).toBeVisible();
  await expect(empty.getByRole('button', { name: 'New comment' })).toBeVisible();
});

test('a failed list query keeps the frame, and Reset view brings the rows back', async ({
  page,
}) => {
  await page.goto(`${tasks}?where[or][0][and][0][nope][equals]=1`);

  const error = page.getByRole('alert').filter({ hasText: "Couldn't load tasks" });

  await expect(error).toBeVisible();
  await expect(page.locator('.fb-view-tabs')).toBeVisible();
  await expect(page.locator('#search-filter-input')).toBeVisible();

  const refresh = page.waitForRequest((request) => request.headers().rsc === '1');

  await error.getByRole('button', { name: 'Retry' }).click();
  await refresh;
  await expect(error).toBeVisible();

  await error.getByRole('button', { name: 'Reset view' }).click();
  await expect(rows(page).first()).toBeVisible();
  await expect(error).toHaveCount(0);
  await expect(page).not.toHaveURL(/nope/);
});

test('a saved filter that no longer applies is cleared with a notice', async ({ page }) => {
  await savedView(page, { where: { or: [{ and: [{ nope: { equals: '1' } }] }] } });
  await page.goto(tasks);

  await expect(
    page.getByText('Your saved filter on "Nope" no longer applies and was cleared.'),
  ).toBeVisible();
  await expect(rows(page).first()).toBeVisible();
  await expect(page).not.toHaveURL(/droppedFilter/);
});

async function storedView(page: Page): Promise<Record<string, unknown> | undefined> {
  const response = await page.request.get('/api/payload-preferences/collection-tasks-view-list');

  return response.ok()
    ? ((await response.json()) as { value?: Record<string, unknown> }).value
    : undefined;
}

const nextFrames = (page: Page) =>
  page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );

test('a crafted droppedFilter link neither announces nor clears a saved filter that works', async ({
  page,
}) => {
  const where = { or: [{ and: [{ title: { like: 'a' } }] }] };

  await savedView(page, { sort: 'title', where });
  await page.goto(`${tasks}?droppedFilter=title`);
  await expect(rows(page).first()).toBeVisible();
  await nextFrames(page);

  await expect(page.getByText(/no longer applies/)).toHaveCount(0);
  expect((await storedView(page))?.where).toEqual(where);
});

test('a saved filter with one stale field names that field, through the redirect', async ({
  page,
}) => {
  await savedView(page, {
    sort: 'title',
    where: { or: [{ and: [{ title: { like: 'a' } }, { nope: { equals: '1' } }] }] },
  });

  await page.goto(tasks);

  await expect(
    page.getByText('Your saved filter on "Nope" no longer applies and was cleared.'),
  ).toBeVisible();
  await expect(rows(page).first()).toBeVisible();
  await expect.poll(async () => (await storedView(page))?.where).toBeUndefined();
  expect((await storedView(page))?.sort).toBe('title');
});

test('the empty and error states fit a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });

  for (const url of [`${tasks}?search=zzzq`, `${tasks}?where[or][0][and][0][nope][equals]=1`]) {
    await page.goto(url);
    await page.locator('.fb-empty-state').waitFor();

    const box = await page.locator('.fb-empty-state').boundingBox();

    expect(box && box.x >= 0 && box.x + box.width <= 390).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      390,
    );
  }
});
