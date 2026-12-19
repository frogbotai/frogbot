import { expect, type Locator, type Page, test } from '@playwright/test';

import { installClock } from './__helpers/clock';
import { timelineStart } from './__helpers/timelineDate';
import { tasksSlug } from './fixtures/question/shared';

const now = '2026-09-08T21:30:00.000Z';
const title = 'Plan the launch';

const views: Record<
  string,
  {
    current?: (page: Page) => Locator;
    path: string;
    record: (page: Page) => Locator;
    width: number;
  }
> = {
  board: {
    width: 1280,
    path: `/collections/${tasksSlug}/board`,
    record: (page) => page.locator('.frog-board__card', { hasText: title }),
  },
  calendar: {
    width: 1280,
    path: `/collections/${tasksSlug}/calendar?mode=week&date=${now}`,
    current: (page) => page.locator('.frog-calendar__event', { hasText: title }),
    record: (page) => page.locator('.frog-calendar__event .fb-record', { hasText: title }),
  },
  timeline: {
    width: 1680,
    path: `/collections/${tasksSlug}/timeline?mode=week&date=${timelineStart(now, 'week')}`,
    record: (page) => page.locator('.frog-timeline__bar', { hasText: title }),
  },
};

let id: string;
let problems: string[];

test.use({ timezoneId: 'America/Los_Angeles' });

test.beforeEach(async ({ page }) => {
  problems = [];
  page.on('pageerror', (error) => problems.push(error.message));

  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(message.text());
  });

  await installClock(page, now);
  await page.route('**/favicon.ico', (route) => route.fulfill({ status: 204 }));
  expect((await page.request.post('/api/browser/reset')).ok()).toBe(true);

  const response = await page.request.post(`/api/${tasksSlug}`, {
    data: { status: 'backlog', title, dueAt: '2026-09-08T16:00:00.000Z' },
  });

  expect(response.ok()).toBe(true);
  id = String((await response.json()).doc.id);
});

test.afterEach(async ({ page }) => {
  expect(problems).toEqual([]);
  expect((await page.request.post('/api/browser/reset')).ok()).toBe(true);
});

for (const [name, view] of Object.entries(views)) {
  test(`${name}: a click opens the record and marks it current, a second click closes it`, async ({
    page,
  }) => {
    await page.setViewportSize({ height: 720, width: view.width });
    await page.goto(view.path);

    const record = view.record(page);
    const current = (view.current ?? view.record)(page);

    await record.click();
    await expect(page).toHaveURL(new RegExp(`record=${id}`));
    await expect(page.locator('.fb-record-panel')).toBeVisible();
    await expect(record).toHaveClass(/fb-record--selected/);
    await expect(current).toHaveAttribute('aria-current', 'true');
    await expect(page.locator('[aria-current="true"]')).toHaveCount(1);

    await record.click();
    await expect(page).not.toHaveURL(/record=/);
    await expect(page.locator('.fb-record-panel')).toHaveCount(0);
    await expect(record).not.toHaveClass(/fb-record--selected/);
    await expect(current).not.toHaveAttribute('aria-current', /.*/);
  });
}

test('list: the open record’s row is current and tinted', async ({ page }) => {
  await page.goto(`/collections/${tasksSlug}?record=${id}`);

  const row = page.getByRole('row').filter({ hasText: title });

  await expect(page.locator('.fb-record-panel')).toBeVisible();
  await expect(row).toHaveAttribute('aria-current', 'true');
  await expect(row).toHaveAttribute('data-selected', '');

  await page.keyboard.press('Escape');
  await expect(row).not.toHaveAttribute('aria-current', /.*/);
});

test('calendar: Tab reaches an event and Enter opens it', async ({ page }) => {
  await page.goto(views.calendar.path);

  const chip = page.locator('.frog-calendar__event', { hasText: title });

  await chip.focus();
  await expect(chip).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`record=${id}`));
  await expect(page.locator('.fb-record-panel')).toBeVisible();
});

test('calendar: the focusable chip of the open record is current', async ({ page }) => {
  await page.goto(`${views.calendar.path}&record=${id}`);
  await expect(page.locator('.fb-record-panel')).toBeVisible();

  const chip = page.locator('.frog-calendar__event', { hasText: title });

  await chip.focus();
  await expect(chip).toBeFocused();
  await expect(chip).toHaveAttribute('aria-current', 'true');
});
