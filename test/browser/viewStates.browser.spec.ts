import { expect, type Page, test } from '@playwright/test';

import { installClock } from './__helpers/clock';
import { timelineStart } from './__helpers/timelineDate';
import { tasksSlug } from './fixtures/question/shared';

const now = '2026-09-08T21:30:00.000Z';

const seed = [
  { status: 'backlog', title: 'Plan the launch', dueAt: '2026-09-08T16:00:00.000Z' },
  { status: 'done', title: 'Evening review', dueAt: '2026-09-09T02:00:00.000Z' },
];

const views = {
  board: {
    item: (page: Page) => page.locator('.frog-board__card', { hasText: 'Plan the launch' }),
    path: `/collections/${tasksSlug}/board`,
  },
  calendar: {
    item: (page: Page) =>
      page.locator('.frog-calendar__event', { hasText: 'Plan the launch' }).first(),
    path: `/collections/${tasksSlug}/calendar?mode=week&date=${now}`,
  },
  timeline: {
    item: (page: Page) => page.locator('.frog-timeline__bar', { hasText: 'Plan the launch' }),
    path: `/collections/${tasksSlug}/timeline?mode=week&date=${timelineStart(now, 'week')}`,
  },
};

const listing = (url: URL) => url.pathname === `/api/${tasksSlug}`;
const viewEmptyStates = '.fb-view-state__empty, .fb-view-state__pill';
const emptyStates = `${viewEmptyStates}, .frog-board__empty`;
const withQuery = (path: string, query: string) =>
  `${path}${path.includes('?') ? '&' : '?'}${query}`;

let problems: string[];

test.use({ timezoneId: 'America/Los_Angeles' });

test.beforeEach(async ({ page }) => {
  problems = [];
  page.on('pageerror', (error) => problems.push(error.message));

  page.on('console', (message) => {
    if (message.type() === 'error' && !/status of 500/.test(message.text())) {
      problems.push(message.text());
    }
  });

  await installClock(page, now);
  await page.route('**/favicon.ico', (route) => route.fulfill({ status: 204 }));
  expect((await page.request.post('/api/browser/reset')).ok()).toBe(true);
});

test.afterEach(() => {
  expect(problems).toEqual([]);
});

async function seedTasks(page: Page) {
  for (const data of seed) {
    expect((await page.request.post(`/api/${tasksSlug}`, { data })).ok()).toBe(true);
  }
}

for (const [view, { item, path }] of Object.entries(views)) {
  test.describe(view, () => {
    test.beforeEach(async ({ page }) => seedTasks(page));

    test('shows a skeleton while loading, never an empty state, then the records', async ({
      page,
    }) => {
      let release = () => undefined as void;
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });

      await page.route(listing, async (route) => {
        await held;
        await route.continue();
      });

      await page.goto(path);
      await expect(page.locator('.fb-skeleton').first()).toBeVisible();
      await expect(page.locator(emptyStates)).toHaveCount(0);
      await expect(page.getByText('No cards')).toHaveCount(0);

      release();
      await expect(item(page)).toBeVisible();
      await expect(page.locator('.fb-skeleton')).toHaveCount(0);
    });

    test('shows a failed load in place with Retry, never a toast', async ({ page }) => {
      await page.route(listing, (route) =>
        route.fulfill({ body: '{"errors":[{"message":"Something went wrong."}]}', status: 500 }),
      );

      await page.goto(path);

      const alert = page.getByRole('alert').filter({ hasText: "Couldn't load tasks" });

      await expect(alert).toContainText('Something went wrong.');
      await expect(page.locator('[data-sonner-toast]')).toHaveCount(0);

      await page.unroute(listing);
      await alert.getByRole('button', { name: 'Retry' }).click();
      await expect(item(page)).toBeVisible();
      await expect(alert).toHaveCount(0);
    });

    test("keeps the records and says Couldn't refresh when a refetch fails", async ({ page }) => {
      await page.goto(path);
      await expect(item(page)).toBeVisible();

      await page.route(listing, (route) =>
        route.fulfill({ body: '{"errors":[{"message":"Something went wrong."}]}', status: 500 }),
      );

      await page
        .locator('main.collection-view')
        .getByPlaceholder(/search/i)
        .first()
        .fill('plan');

      const banner = page.getByRole('alert').filter({ hasText: "Couldn't refresh" });

      await expect(banner).toBeVisible();
      await expect(item(page)).toBeVisible();

      await page.unroute(listing);
      await banner.getByRole('button', { name: 'Retry' }).click();
      await expect(banner).toHaveCount(0);
    });

    test('says why a search finds nothing, and Clear search brings the records back', async ({
      page,
    }) => {
      await page.goto(withQuery(path, 'search=zzzzqqq'));

      const empty = page.getByRole('status').filter({ hasText: 'No tasks match' });

      await expect(empty).toBeVisible();
      await empty.getByRole('button', { name: 'Clear search' }).click();
      await expect(item(page)).toBeVisible();
      await expect(empty).toHaveCount(0);
      await expect(page).not.toHaveURL(/search=zzzzqqq/);
    });
  });
}

test('an empty calendar week names the range and jumps to the next record', async ({ page }) => {
  await seedTasks(page);
  await page.goto(`/collections/${tasksSlug}/calendar?mode=week&date=2026-08-20T19:00:00.000Z`);

  const pill = page.locator('.fb-view-state__pill');

  await expect(pill).toContainText('Nothing scheduled this week');
  await pill.getByRole('button', { name: 'Next: Sep 8 →' }).click();
  await expect(views.calendar.item(page)).toBeVisible();
  await expect(pill).toHaveCount(0);
});

test('a board with no records yet shows only its columns and their Add buttons', async ({
  page,
}) => {
  await page.goto(views.board.path);
  await expect(page.getByRole('button', { name: /^Add a card to/ }).first()).toBeVisible();
  await expect(page.locator('.fb-skeleton')).toHaveCount(0);
  await expect(page.getByText('No tasks yet')).toHaveCount(0);
  await expect(page.locator(viewEmptyStates)).toHaveCount(0);
});

test('a board search that finds nothing lays the pill over its columns', async ({ page }) => {
  const column = page.locator('.frog-board__column').first();

  await page.goto(views.board.path);
  await expect(column).toBeVisible();

  const top = (await column.boundingBox())?.y;

  await page.goto(withQuery(views.board.path, 'search=zzzzqqq'));

  const pill = page.locator('.fb-view-state__pill').filter({ hasText: 'No tasks match' });

  await expect(pill.getByRole('button', { name: 'Clear search' })).toBeVisible();
  await expect(page.locator('.fb-view-state__empty')).toHaveCount(0);
  expect((await column.boundingBox())?.y).toBe(top);
});

test('an empty calendar shows no empty note', async ({ page }) => {
  await page.goto(views.calendar.path);

  await expect(page.locator('.frog-calendar[aria-busy]')).toHaveCount(0);
  await expect(page.getByText('No tasks yet')).toHaveCount(0);
  await expect(page.locator(viewEmptyStates)).toHaveCount(0);
});

test('an empty timeline keeps its header and shows one light row whose New dates the record today', async ({
  page,
}) => {
  for (const query of ['', 'groupBy=channel']) {
    await page.goto(query ? withQuery(views.timeline.path, query) : views.timeline.path);
    await expect(page.locator('.frog-timeline[aria-busy]')).toHaveCount(0);

    const row = page.locator('.frog-timeline__empty');

    await expect(page.locator('.frog-timeline__scale')).toBeVisible();
    await expect(row).toHaveText(/No tasks yet/);
    await expect(page.locator(viewEmptyStates)).toHaveCount(0);

    await row.getByRole('button', { name: 'New' }).click();

    const panel = page.locator('.fb-record-panel');

    await expect(panel.getByTitle('Due At')).toBeVisible();
    await expect(panel.getByText('No due at')).toHaveCount(0);
    await expect(panel.getByRole('button', { name: 'Due At' })).toContainText('Today');
  }
});

test("the timeline's toolbar New dates the record today", async ({ page }) => {
  await page.goto(views.timeline.path);
  await expect(page.locator('.frog-timeline[aria-busy]')).toHaveCount(0);

  await page
    .getByRole('button', { name: /^New task/ })
    .first()
    .click();

  const panel = page.locator('.fb-record-panel');

  await expect(panel.getByTitle('Due At')).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Due At' })).toContainText('Today');
});

test('a calendar week whose only record starts at the next week boundary is empty', async ({
  page,
}) => {
  const data = { dueAt: '2026-09-13T07:00:00.000Z', status: 'backlog', title: 'Boundary' };

  expect((await page.request.post(`/api/${tasksSlug}`, { data })).ok()).toBe(true);
  await page.goto(views.calendar.path);
  await expect(page.locator('.frog-calendar[aria-busy]')).toHaveCount(0);
  await expect(page.locator('.frog-calendar__event', { hasText: 'Boundary' })).toHaveCount(0);
  await expect(page.locator('.fb-view-state__pill')).toContainText('Nothing scheduled this week');
});

test('a timeline whose only record sits in the hidden padding day is empty', async ({ page }) => {
  const data = {
    dueAt: '2026-08-22T12:00:00.000Z',
    endsAt: '2026-08-22T20:00:00.000Z',
    status: 'backlog',
    title: 'Padding',
  };

  expect((await page.request.post(`/api/${tasksSlug}`, { data })).ok()).toBe(true);
  await page.goto(views.timeline.path);
  await expect(page.locator('.frog-timeline[aria-busy]')).toHaveCount(0);
  await expect(page.locator('.frog-timeline__bar', { hasText: 'Padding' })).toHaveCount(0);
  await expect(page.locator('.fb-view-state__pill')).toContainText('Nothing scheduled');
});
