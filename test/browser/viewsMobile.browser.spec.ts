import { expect, type Page, test } from '@playwright/test';

import { installClock } from './__helpers/clock';
import { timelineStart } from './__helpers/timelineDate';
import { tasksSlug } from './fixtures/question/shared';

const now = '2026-09-08T21:30:00.000Z';

const views = {
  list: `/collections/${tasksSlug}`,
  board: `/collections/${tasksSlug}/board`,
  calendar: `/collections/${tasksSlug}/calendar?date=${now}`,
  timeline: `/collections/${tasksSlug}/timeline?mode=week&date=${timelineStart(now, 'day')}`,
};

const title = 'Plan the launch';

const pressedMode = (page: Page) =>
  page.locator(
    '.frog-calendar__modes button[aria-pressed="true"], .frog-calendar__mode-menu option:checked',
  );

async function pickMode(page: Page, label: string) {
  const menu = page.getByRole('combobox', { name: 'Mode' });

  if (await menu.isVisible()) return menu.selectOption({ label });

  await page.locator('.frog-calendar__modes button', { hasText: label.toLowerCase() }).focus();
  await page.keyboard.press('Enter');
}

const savedMode = async (page: Page) => {
  const response = await page.request.get(
    `/api/payload-preferences/collection-${tasksSlug}-view-calendar`,
  );

  return response.ok() ? (await response.json()).value?.mode : undefined;
};

let id: string;

test.use({ timezoneId: 'America/Los_Angeles' });

test.beforeEach(async ({ page }) => {
  await installClock(page, now);
  expect((await page.request.post('/api/browser/reset')).ok()).toBe(true);

  for (const data of [
    { status: 'backlog', title, dueAt: '2026-09-08T16:00:00.000Z' },
    { status: 'done', title: 'Evening review', dueAt: '2026-09-09T02:00:00.000Z' },
  ]) {
    const response = await page.request.post(`/api/${tasksSlug}`, { data });

    expect(response.ok()).toBe(true);
    if (data.title === title) id = String((await response.json()).doc.id);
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
    await expect(pressedMode(page)).toHaveText('Day');
    await expect(page).not.toHaveURL(/mode=/);
    await expect(page.getByText(title).first()).toBeVisible();

    await page.goto(`${views.calendar}&mode=week`);
    await expect(page.locator('.collection-view__view')).toHaveAttribute('data-width', 'phone');
    await expect(page).toHaveURL(/mode=week/);
    await expect(pressedMode(page)).toHaveText('3 days');
    await expect(page.locator('.frog-calendar__day-column')).toHaveCount(3);
  });

  test('a list first loaded empty is measured once results appear', async ({ page }) => {
    await page.goto(`/collections/${tasksSlug}?search=zzznothing`);
    await expect(page.locator('.fb-view-state__empty')).toBeVisible();
    await expect(page.locator('.fb-nav-shell')).toHaveAttribute('data-nav-hydrated', 'true');

    await page
      .locator('main.collection-view')
      .getByPlaceholder(/search/i)
      .first()
      .fill('');

    await expect(page.getByRole('row').filter({ hasText: title })).toBeVisible();
    await expect(page.locator('.collection-view__view')).toHaveAttribute('data-width', 'phone');
  });
});

for (const [name, path] of Object.entries(views)) {
  test(`landscape 844x390 gives the ${name} the wide layout`, async ({ page }) => {
    await page.setViewportSize({ height: 390, width: 844 });
    await page.goto(path);
    await expect(page.locator('.collection-view__view')).toHaveAttribute('data-width', 'wide');
  });
}

for (const width of [1280, 1440]) {
  test(`at ${width}px, opening and closing a record keeps Week`, async ({ page }) => {
    await page.setViewportSize({ height: 720, width });
    await page.goto(`${views.calendar}&mode=week`);
    await expect.poll(() => savedMode(page)).toBe('week');
    await page.goto(views.calendar);
    await expect(pressedMode(page)).toHaveText('Week');

    await page.locator('.frog-calendar__event .fb-record', { hasText: title }).click();
    await expect(page.locator('.fb-record-panel')).toBeVisible();
    await expect(pressedMode(page)).toHaveText(/^(Week|3 days)$/);
    await expect(page).not.toHaveURL(/mode=day/);

    await page.keyboard.press('Escape');
    await expect(page.locator('.fb-record-panel')).toHaveCount(0);
    await expect(pressedMode(page)).toHaveText('Week');
  });
}

test('at 1280px with the panel open, picking Day is saved', async ({ page }) => {
  await page.setViewportSize({ height: 720, width: 1280 });
  await page.goto(`${views.calendar}&mode=week&record=${id}`);
  await expect(page.locator('.fb-record-panel')).toBeVisible();
  await expect.poll(() => savedMode(page)).toBe('week');

  await pickMode(page, 'Day');
  await expect(page).toHaveURL(/mode=day/);
  await expect.poll(() => savedMode(page)).toBe('day');
});

test('a phone’s automatic Day, then widening, never saves Day', async ({ page }) => {
  const savedModes: unknown[] = [];

  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().includes('-view-calendar')) {
      savedModes.push(request.postDataJSON()?.value?.mode);
    }
  });

  await page.setViewportSize({ height: 900, width: 1280 });
  await page.goto(`${views.calendar}&mode=week`);
  await expect.poll(() => savedMode(page)).toBe('week');

  await page.setViewportSize({ height: 844, width: 390 });
  await page.goto(views.calendar);
  await expect(pressedMode(page)).toHaveText('Day');

  await page.setViewportSize({ height: 900, width: 1280 });
  await expect(page.locator('.collection-view__view')).toHaveAttribute('data-width', 'wide');
  await expect(pressedMode(page)).toHaveText('Week');

  await page.locator('.frog-calendar__modes button', { hasText: 'month' }).click();
  await expect.poll(() => savedMode(page)).toBe('month');
  expect(savedModes).not.toContain('day');
});

test('a wide calendar keeps its saved mode', async ({ page }) => {
  await page.setViewportSize({ height: 900, width: 1280 });
  await page.goto(views.calendar);
  await expect(page.locator('.collection-view__view')).toHaveAttribute('data-width', 'wide');
  await expect(page).not.toHaveURL(/mode=day/);
});
