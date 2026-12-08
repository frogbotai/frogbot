import { expect, test } from '@playwright/test';

import { tasksSlug } from './fixtures/question/shared';

const now = '2026-09-08T21:30:00.000Z';

const views = {
  list: `/collections/${tasksSlug}`,
  board: `/collections/${tasksSlug}/board`,
  calendar: `/collections/${tasksSlug}/calendar?date=${now}`,
  timeline: `/collections/${tasksSlug}/timeline?mode=week&date=${now}`,
};

test.use({ timezoneId: 'America/Los_Angeles' });

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(now);
  expect((await page.request.post('/api/browser/reset')).ok()).toBe(true);

  for (const data of [
    { status: 'backlog', title: 'Plan the launch', dueAt: '2026-09-08T16:00:00.000Z' },
    { status: 'done', title: 'Evening review', dueAt: '2026-09-09T02:00:00.000Z' },
  ]) {
    expect((await page.request.post(`/api/${tasksSlug}`, { data })).ok()).toBe(true);
  }
});

test.afterEach(async ({ page }) => {
  expect((await page.request.post('/api/browser/reset')).ok()).toBe(true);
});

test.describe('at 320px', () => {
  test.use({ viewport: { height: 700, width: 320 } });

  for (const [name, path] of Object.entries(views)) {
    test(`the ${name} never scrolls the page sideways`, async ({ page }) => {
      await page.goto(path);
      await expect(page.getByText('Plan the launch').first()).toBeVisible();

      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        ),
      ).toBeLessThanOrEqual(0);
    });
  }
});

test.describe('at 390px', () => {
  test.use({ viewport: { height: 844, width: 390 } });

  test('the calendar opens on Day, and an explicit mode wins', async ({ page }) => {
    await page.goto(views.calendar);
    await expect(page).toHaveURL(/mode=day/);
    await expect(page.getByText('Plan the launch').first()).toBeVisible();

    await page.goto(`${views.calendar}&mode=week`);
    await expect(page.locator('.collection-view__view')).toHaveAttribute('data-width', 'phone');
    await expect(page).toHaveURL(/mode=week/);
  });
});

test('a wide calendar keeps its saved mode', async ({ page }) => {
  await page.setViewportSize({ height: 900, width: 1280 });
  await page.goto(views.calendar);
  await expect(page.locator('.collection-view__view')).toHaveAttribute('data-width', 'wide');
  await expect(page).not.toHaveURL(/mode=day/);
});
