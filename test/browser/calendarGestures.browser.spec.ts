import { expect, type Locator, type Page, test, type TestInfo } from '@playwright/test';

import { installClock } from './__helpers/clock';
import { tasksSlug } from './fixtures/question/shared';

const now = '2026-09-08T15:00:00.000Z';
const week = `/collections/${tasksSlug}/calendar?mode=week&date=${now}`;
const review = {
  dueAt: '2026-09-09T17:00:00.000Z',
  endsAt: '2026-09-09T18:00:00.000Z',
  title: 'Design review',
};

let problems: string[];
let reviewId: string;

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

async function grid(page: Page) {
  await page.locator('.frog-calendar__event').first().waitFor();

  const hour = await page
    .locator('.frog-calendar__time-grid')
    .evaluate((element) =>
      parseFloat(getComputedStyle(element).getPropertyValue('--frog-calendar-hour')),
    );

  await page.locator('.frog-calendar__time-scroll').evaluate((scroll, top) => {
    scroll.scrollTop = top;
  }, 7 * hour);

  const tuesday = await boxOf(page.locator('.frog-calendar__day-column').nth(2));

  return { hour, tuesday, y: (hours: number) => tuesday.y + hours * hour };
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

  const response = await page.request.post(`/api/${tasksSlug}`, { data: review });

  expect(response.ok()).toBe(true);
  reviewId = String(((await response.json()) as { doc: { id: string } }).doc.id);
});

test.afterEach(async ({ page }) => {
  expect(problems).toEqual([]);
  expect((await page.request.post('/api/browser/reset')).ok()).toBe(true);
});

test('dragging from 9:00 to 10:30 draws a labelled block, and the dashed New task block stays while the panel is open', async ({
  page,
}, testInfo) => {
  await page.goto(week);
  const { tuesday, y } = await grid(page);
  const x = tuesday.x + tuesday.width / 3;

  await page.mouse.move(x, y(9) + 1);
  await page.mouse.down();
  await page.mouse.move(x, y(10.5) + 1, { steps: 10 });

  const draft = page.locator('.frog-calendar__draft');

  await expect(draft.locator('.frog-calendar__draft-time')).toHaveText('9 – 10:30a');
  await expect(draft.locator('.frog-calendar__draft-duration')).toHaveText('1 h 30 m');
  await attach(page, testInfo, 'drag-create');
  await page.mouse.up();

  await expect(page.locator('.fb-record-panel #field-title')).toBeVisible();

  const pending = page.locator('.frog-calendar__draft--pending');

  await expect(pending).toContainText('New task');
  await expect(pending).toContainText('9 – 10:30a');
  await attach(page, testInfo, 'pending-create');

  await page.locator('.fb-record-panel').getByRole('button', { name: 'Close' }).click();
  await expect(pending).toHaveCount(0);
});

test('Esc mid-drag removes the block and opens nothing', async ({ page }) => {
  await page.goto(week);
  const { tuesday, y } = await grid(page);
  const x = tuesday.x + tuesday.width / 3;

  await page.mouse.move(x, y(9) + 1);
  await page.mouse.down();
  await page.mouse.move(x, y(10) + 1, { steps: 6 });
  await expect(page.locator('.frog-calendar__draft')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await page.mouse.up();

  await expect(page.locator('.frog-calendar__draft')).toHaveCount(0);
  await expect(page.locator('.fb-record-panel #field-title')).toHaveCount(0);
});

test('one click creates 30 minutes at the nearest quarter hour', async ({ page }) => {
  await page.goto(week);
  const { tuesday, y } = await grid(page);

  await page.mouse.click(tuesday.x + tuesday.width / 3, y(9 + 50 / 60));
  await page.locator('.fb-record-panel #field-title').fill('Quick call');
  await page.locator('.fb-record-panel-header__save').click();

  await expect
    .poll(async () => {
      const found = await page.request.get(
        `/api/${tasksSlug}?where[title][equals]=Quick%20call&depth=0`,
      );

      return ((await found.json()) as { docs: { dueAt?: string; endsAt?: string }[] }).docs[0];
    })
    .toMatchObject({ dueAt: '2026-09-08T16:45:00.000Z', endsAt: '2026-09-08T17:15:00.000Z' });
});

test('moving shows the new range where it will land, grabbed where it was held', async ({
  page,
}, testInfo) => {
  await page.goto(week);
  const { hour } = await grid(page);
  const chip = page.locator('.frog-calendar__event', { hasText: review.title });
  const from = await boxOf(chip);
  const x = from.x + from.width / 2;

  await page.mouse.move(x, from.y + hour / 2);
  await page.mouse.down();
  await page.mouse.move(x, from.y + hour / 2 + 1.25 * hour, { steps: 12 });

  const draft = page.locator('.frog-calendar__draft--move');

  await expect(draft.locator('.frog-calendar__draft-time')).toHaveText('11:15a – 12:15p');
  await attach(page, testInfo, 'move-label');
  await page.mouse.up();

  await expect
    .poll(async () => {
      const saved = await page.request.get(`/api/${tasksSlug}/${reviewId}`);

      return (await saved.json()) as { dueAt: string; endsAt: string };
    })
    .toMatchObject({ dueAt: '2026-09-09T18:15:00.000Z', endsAt: '2026-09-09T19:15:00.000Z' });
});

test('switching windows mid-move cancels it and saves nothing', async ({ page }) => {
  await page.goto(week);
  const { hour } = await grid(page);
  const chip = page.locator('.frog-calendar__event', { hasText: review.title });
  const from = await boxOf(chip);
  const x = from.x + from.width / 2;
  let patches = 0;

  page.on('request', (request) => {
    if (request.method() === 'PATCH') patches += 1;
  });

  await page.mouse.move(x, from.y + hour / 2);
  await page.mouse.down();
  await page.mouse.move(x, from.y + hour / 2 + 1.25 * hour, { steps: 12 });
  await expect(page.locator('.frog-calendar__draft--move')).toHaveCount(1);
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await expect(page.locator('.frog-calendar__draft--move')).toHaveCount(0);
  await page.mouse.up();

  await expect(chip).toBeVisible();
  expect(patches).toBe(0);
});

test('a click on empty grid with a panel open only closes the panel', async ({ page }) => {
  await page.goto(week);
  const { tuesday, y } = await grid(page);

  await page.locator('.frog-calendar__event', { hasText: review.title }).click();
  await expect(page.locator('.fb-record-panel #field-title')).toHaveValue(review.title);
  await expect(page.locator('.loading-overlay')).toHaveCount(0);
  await page.mouse.click(tuesday.x + tuesday.width / 3, y(14));

  await expect(page.locator('.fb-record-panel')).toHaveCount(0);
  await expect(page.locator('.frog-calendar__draft--pending')).toHaveCount(0);

  await page.mouse.click(tuesday.x + tuesday.width / 3, y(9));
  await expect(page.locator('.fb-record-panel #field-title')).toBeVisible();
  await expect(page.locator('.loading-overlay')).toHaveCount(0);
  await page.mouse.click(tuesday.x + tuesday.width / 3, y(14));

  await expect(page.locator('.fb-record-panel')).toHaveCount(0);
  await expect(page.locator('.frog-calendar__draft--pending')).toHaveCount(0);
});

test('resizing shows the moving edge time beside the chip', async ({ page }, testInfo) => {
  await page.goto(week);
  const { hour } = await grid(page);
  const chip = page.locator('.frog-calendar__event', { hasText: review.title });
  const handle = chip.getByLabel('Resize end');

  await chip.hover();
  const box = await boxOf(handle);

  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();

  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 0.75 * hour, {
    steps: 8,
  });

  await expect(page.locator('.frog-calendar__edge-time')).toHaveText('11:45a');
  await attach(page, testInfo, 'resize-label');
  await page.mouse.up();

  await expect
    .poll(async () => {
      const saved = await page.request.get(`/api/${tasksSlug}/${reviewId}`);

      return ((await saved.json()) as { endsAt: string }).endsAt;
    })
    .toBe('2026-09-09T18:45:00.000Z');
});

test('dragging a new block to the bottom edge scrolls the grid', async ({ page }) => {
  await page.goto(week);
  const { hour, tuesday, y } = await grid(page);
  const scroller = page.locator('.frog-calendar__time-scroll');

  await scroller.evaluate((element) => {
    element.scrollTop = 0;
  });

  const bottom = (await boxOf(scroller)).y + (await boxOf(scroller)).height;
  const top = await scroller.evaluate((element) => element.scrollTop);
  const x = tuesday.x + tuesday.width / 3;

  await page.mouse.move(x, y(9) + 7 * hour);
  await page.mouse.down();
  await page.mouse.move(x, bottom - 4, { steps: 12 });

  await expect
    .poll(() => scroller.evaluate((element) => element.scrollTop))
    .toBeGreaterThan(top + 100);
  await expect(page.locator('.frog-calendar__draft')).toBeVisible();

  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(page.locator('.frog-calendar__draft')).toHaveCount(0);
});

test('holding a moved chip at the right edge pages to next week, and the drop saves there', async ({
  page,
}, testInfo) => {
  await page.goto(week);
  await grid(page);
  const chip = page.locator('.frog-calendar__event', { hasText: review.title });
  const from = await boxOf(chip);
  const days = await boxOf(page.locator('.frog-calendar__day-columns'));
  const y = from.y + from.height / 2;

  await page.mouse.move(from.x + from.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(days.x + days.width - 8, y, { steps: 16 });

  await page.waitForFunction(
    () =>
      document.querySelector('.frog-calendar__header strong')?.textContent === 'Sep 13 – 19, 2026',
    undefined,
    { polling: 'raf' },
  );

  await page.mouse.move(days.x + days.width - days.width / 14, y);
  await attach(page, testInfo, 'edge-page');
  await page.mouse.up();

  await expect
    .poll(async () => {
      const saved = await page.request.get(`/api/${tasksSlug}/${reviewId}`);

      return (await saved.json()) as { dueAt: string; endsAt: string };
    })
    .toMatchObject({ dueAt: '2026-09-19T17:00:00.000Z', endsAt: '2026-09-19T18:00:00.000Z' });
});

test('holding a moved chip over the header › pages to next week, and Esc keeps it unsaved', async ({
  page,
}) => {
  await page.goto(week);
  await grid(page);
  const chip = page.locator('.frog-calendar__event', { hasText: review.title });
  const from = await boxOf(chip);
  const next = await boxOf(
    page.locator('.frog-calendar__header').getByRole('button', { name: 'Next' }),
  );

  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(next.x + next.width / 2, next.y + next.height / 2, { steps: 16 });

  await expect(page.locator('.frog-calendar__header strong')).toHaveText('Sep 13 – 19, 2026');
  await page.keyboard.press('Escape');
  await page.mouse.up();

  const saved = await page.request.get(`/api/${tasksSlug}/${reviewId}`);

  expect(((await saved.json()) as { dueAt: string }).dueAt).toBe(review.dueAt);
});

test('dragging a bar end in month stretches it by whole days, with a day-count pill', async ({
  page,
}, testInfo) => {
  const response = await page.request.post(`/api/${tasksSlug}`, {
    data: {
      dueAt: '2026-09-14T07:00:00.000Z',
      endsAt: '2026-09-16T07:00:00.000Z',
      title: 'Offsite',
    },
  });

  const id = String(((await response.json()) as { doc: { id: string } }).doc.id);

  await page.goto(`/collections/${tasksSlug}/calendar?mode=month&date=${now}`);
  const bar = page.locator('.frog-calendar__event--bar', { hasText: 'Offsite' });

  await bar.hover();
  const handle = await boxOf(bar.getByLabel('Resize end'));
  const target = await boxOf(page.locator('[data-calendar-day="2026-09-18"]'));

  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(target.x + target.width / 2, handle.y + handle.height / 2, { steps: 10 });

  await expect(page.locator('.frog-calendar__edge-time--bar')).toHaveText('Sep 14 – 18 · 5 days');
  await attach(page, testInfo, 'bar-resize');
  await page.mouse.up();

  await expect
    .poll(async () => {
      const saved = await page.request.get(`/api/${tasksSlug}/${id}`);

      return (await saved.json()) as { dueAt: string; endsAt: string };
    })
    .toMatchObject({ dueAt: '2026-09-14T07:00:00.000Z', endsAt: '2026-09-19T07:00:00.000Z' });
});

test.describe('at 1600 px', () => {
  test.use({ viewport: { height: 1100, width: 1600 } });

  test('drawing on Friday keeps Friday on screen when the panel narrows the week', async ({
    page,
  }) => {
    await page.goto(week);
    const { hour } = await grid(page);
    const friday = await boxOf(page.locator('.frog-calendar__day-column').nth(5));
    const x = friday.x + friday.width / 2;
    const y = (hours: number) => friday.y + hours * hour;

    await page.mouse.move(x, y(9) + 1);
    await page.mouse.down();
    await page.mouse.move(x, y(10) + 1, { steps: 10 });
    await page.mouse.up();

    await expect(page.locator('.fb-record-panel #field-title')).toBeVisible();

    const pending = page.locator('.frog-calendar__draft--pending');

    await expect(pending).toBeInViewport();
    await expect(page.locator('.frog-calendar__header strong')).toContainText('11');

    await page.locator('.fb-record-panel').getByRole('button', { name: 'Close' }).click();
    await expect(page.locator('.frog-calendar__day-column')).toHaveCount(7);
  });
});

test.describe('on a phone', () => {
  test.use({ viewport: { height: 844, width: 390 } });

  test('a long-press on empty grid starts a create', async ({ page }) => {
    await page.goto(`/collections/${tasksSlug}/calendar?mode=day&date=${now}`);
    const { tuesday, y } = await (async () => {
      await page.locator('.frog-calendar__day-column').first().waitFor();
      const hour = await page
        .locator('.frog-calendar__time-grid')
        .evaluate((element) =>
          parseFloat(getComputedStyle(element).getPropertyValue('--frog-calendar-hour')),
        );

      await page.locator('.frog-calendar__time-scroll').evaluate((scroll, top) => {
        scroll.scrollTop = top;
      }, 7 * hour);

      const column = await boxOf(page.locator('.frog-calendar__day-column').first());

      return { tuesday: column, y: (hours: number) => column.y + hours * hour };
    })();

    const x = tuesday.x + tuesday.width / 3;
    const column = page.locator('.frog-calendar__day-column').first();

    await column.dispatchEvent('pointerdown', {
      button: 0,
      clientX: x,
      clientY: y(9) + 1,
      isPrimary: true,
      pointerId: 7,
      pointerType: 'touch',
    });

    await expect(page.locator('.frog-calendar__draft')).toHaveCount(1, { timeout: 2_000 });

    await page.evaluate(
      ({ clientX, clientY }) =>
        window.dispatchEvent(
          new PointerEvent('pointerup', { clientX, clientY, pointerId: 7, pointerType: 'touch' }),
        ),
      { clientX: x, clientY: y(9) + 1 },
    );

    await expect(page.locator('.fb-record-panel #field-title')).toBeVisible();
  });
});
