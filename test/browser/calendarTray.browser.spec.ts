import { expect, type Locator, type Page, test, type TestInfo } from '@playwright/test';

import { installClock } from './__helpers/clock';
import { tasksSlug } from './fixtures/question/shared';

const now = '2026-09-08T15:00:00.000Z';
const week = `/collections/${tasksSlug}/calendar?mode=week&date=${now}`;
const month = `/collections/${tasksSlug}/calendar?mode=month&date=${now}`;

let problems: string[];

test.use({ timezoneId: 'America/Los_Angeles', viewport: { height: 1100, width: 1280 } });

async function attach(page: Page, testInfo: TestInfo, name: string) {
  const file = testInfo.outputPath(`${name}.png`);

  await page.screenshot({ path: file });
  await testInfo.attach(name, { contentType: 'image/png', path: file });
}

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();

  if (!box) throw new Error('missing calendar box');

  return box;
}

async function create(page: Page, data: Record<string, unknown>) {
  const response = await page.request.post(`/api/${tasksSlug}`, { data });

  expect(response.ok()).toBe(true);

  return String(((await response.json()) as { doc: { id: string } }).doc.id);
}

const read = async (page: Page, id: string) =>
  (await (await page.request.get(`/api/${tasksSlug}/${id}`)).json()) as {
    dueAt?: string | null;
    endsAt?: string | null;
  };

const settled = (page: Page) =>
  page
    .locator('.frog-tray')
    .evaluate((tray) =>
      Promise.all(tray.getAnimations({ subtree: true }).map((animation) => animation.finished)),
    );

async function lift(page: Page, title: string) {
  await settled(page);

  const row = await boxOf(page.locator('.frog-tray__row', { hasText: title }));

  await page.mouse.move(row.x + 40, row.y + row.height / 2);
  await page.mouse.down();
  await page.mouse.move(row.x + 20, row.y + row.height / 2, { steps: 3 });
  await expect(page.locator('.frog-tray')).toHaveClass(/frog-tray--collapsed/);
  await settled(page);
}

test.beforeEach(async ({ page }) => {
  problems = [];
  page.on('pageerror', (error) => problems.push(error.message));

  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(message.text());
  });

  await page.route('**/favicon.ico', (route) => route.fulfill({ status: 204 }));
  await installClock(page, now);
  expect((await page.request.post('/api/browser/reset')).ok()).toBe(true);

  await create(page, {
    dueAt: '2026-09-09T17:00:00.000Z',
    endsAt: '2026-09-09T18:00:00.000Z',
    title: 'Design review',
  });
});

test.afterEach(async ({ page }) => {
  expect(problems).toEqual([]);
  expect((await page.request.post('/api/browser/reset')).ok()).toBe(true);
});

test('a row dropped on Tuesday 10:00 in week view takes 10:00 to 10:30, leaves the tray and stays after a reload', async ({
  page,
}, testInfo) => {
  const id = await create(page, { title: 'Plan hiring' });

  await create(page, { title: 'Draft the FAQ' });
  await page.goto(week);
  await page.locator('.frog-calendar__event').first().waitFor();

  const toggle = page.locator('.frog-tray-toggle');

  await expect(toggle).toHaveText('Unscheduled (2)');
  await toggle.click();

  const tray = page.locator('.frog-tray');

  await expect(tray.locator('.frog-tray__row')).toHaveCount(2);

  const hour = await page
    .locator('.frog-calendar__time-grid')
    .evaluate((element) =>
      parseFloat(getComputedStyle(element).getPropertyValue('--frog-calendar-hour')),
    );

  await page.locator('.frog-calendar__time-scroll').evaluate((scroll, top) => {
    scroll.scrollTop = top;
  }, 7 * hour);

  await lift(page, 'Plan hiring');

  const tuesday = await boxOf(page.locator('.frog-calendar__day-column').nth(2));

  await page.mouse.move(tuesday.x + tuesday.width / 3, tuesday.y + 10 * hour + 2, { steps: 8 });
  await expect(page.locator('.frog-calendar__draft--pending')).toContainText('Plan hiring');
  await attach(page, testInfo, 'calendar-tray-drop');
  await page.mouse.up();

  await expect(toggle).toHaveText('Unscheduled (1)');
  await expect(tray).not.toHaveClass(/frog-tray--collapsed/);
  await expect.poll(async () => (await read(page, id)).dueAt).toBe('2026-09-08T17:00:00.000Z');
  expect((await read(page, id)).endsAt).toBe('2026-09-08T17:30:00.000Z');

  await page.reload();
  await expect(page.locator('.frog-calendar__event', { hasText: 'Plan hiring' })).toBeVisible();
});

test('a row dropped on a month cell takes that whole day, and Escape mid-drag schedules nothing', async ({
  page,
}) => {
  const id = await create(page, { title: 'Plan hiring' });

  await page.goto(month);
  await page.locator('.frog-tray-toggle').click();

  const toCell = async () => {
    await lift(page, 'Plan hiring');

    const cell = await boxOf(page.locator('[data-calendar-day="2026-09-17"]'));

    await page.mouse.move(cell.x + cell.width / 2, cell.y + cell.height - 8, { steps: 8 });
  };

  await toCell();
  await expect(page.locator('[data-calendar-day="2026-09-17"][data-drop]')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(page.locator('[data-drop]')).toHaveCount(0);
  expect((await read(page, id)).dueAt ?? null).toBeNull();

  await toCell();
  await page.mouse.up();

  await expect.poll(async () => (await read(page, id)).dueAt).toBe('2026-09-17T07:00:00.000Z');
  expect((await read(page, id)).endsAt).toBe('2026-09-18T07:00:00.000Z');
});

test('a task with only an end date shows on its end day, not in the tray, and a search that matches nothing undated hides the button', async ({
  page,
}) => {
  await create(page, { endsAt: '2026-09-10T20:00:00.000Z', title: 'Ship the notes' });
  await create(page, { title: 'Plan hiring' });
  await page.goto(month);

  const notes = await boxOf(page.locator('.frog-calendar__event', { hasText: 'Ship the notes' }));
  const day = await boxOf(page.locator('[data-calendar-day="2026-09-10"]'));

  expect(notes.x + notes.width / 2).toBeGreaterThan(day.x);
  expect(notes.x + notes.width / 2).toBeLessThan(day.x + day.width);
  await expect(page.locator('.frog-tray-toggle')).toHaveText('Unscheduled (1)');

  await page.goto(`${month}&search=Design`);
  await expect(page.locator('.frog-calendar__event').first()).toBeVisible();
  await expect(page.locator('.frog-tray-toggle')).toHaveCount(0);
});
