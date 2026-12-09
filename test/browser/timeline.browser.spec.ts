import { expect, type Locator, type Page, test, type TestInfo } from '@playwright/test';

import { readBackground, setAdminTheme } from './__helpers/adminTheme';
import { contrast, flatten, shownBackground } from './__helpers/color';
import { timelineStart } from './__helpers/timelineDate';
import { tasksSlug } from './fixtures/question/shared';

const now = '2026-09-08T21:30:00.000Z';
const DAY = 86_400_000;
const timeline = (scale = 'day') =>
  `/collections/${tasksSlug}/timeline?mode=${scale}&date=${timelineStart(now, scale)}`;

const calendar = `/collections/${tasksSlug}/calendar?mode=week&date=${now}`;

const tasks = {
  plan: {
    status: 'backlog',
    title: 'Plan the launch',
    dueAt: '2026-09-08T16:00:00.000Z',
    endsAt: '2026-09-10T18:00:00.000Z',
  },
  evening: {
    title: 'Evening review',
    dueAt: '2026-09-09T02:00:00.000Z',
    endsAt: '2026-09-09T03:00:00.000Z',
  },
  dueOnly: { status: 'done', title: 'Ship the notes', endsAt: '2026-09-12T18:00:00.000Z' },
};

const ids: Record<string, string> = {};
let problems: string[];

const bar = (page: Page, title: string) =>
  page.locator('.frog-timeline__bar', { has: page.getByText(title, { exact: true }) });

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();

  if (!box) throw new Error('missing timeline box');

  return box;
}

async function dayWidth(page: Page) {
  return page
    .locator('.frog-timeline__track')
    .first()
    .evaluate((track) => track.getBoundingClientRect().width / 21);
}

async function dayOf(page: Page, title: string) {
  const track = await boxOf(page.locator('.frog-timeline__track').first());
  const box = await boxOf(bar(page, title));

  return Math.floor((box.x - track.x + 4) / (track.width / 21));
}

async function calendarColumn(page: Page, title: string) {
  return page
    .locator('.frog-calendar__event', { has: page.getByText(title, { exact: true }) })
    .first()
    .evaluate((element) => {
      if (element.closest('.frog-calendar__all-day')) {
        const left = element.getBoundingClientRect().left + 4;

        return [...document.querySelectorAll('.frog-calendar__all-day-cell')].findIndex((cell) => {
          const box = cell.getBoundingClientRect();

          return box.left <= left && left < box.right;
        });
      }

      return [...document.querySelectorAll('.frog-calendar__day-column')].indexOf(
        element.closest('.frog-calendar__day-column') as Element,
      );
    });
}

async function task(page: Page, key: string) {
  const response = await page.request.get(`/api/${tasksSlug}/${ids[key]}`);

  return (await response.json()) as { dueAt?: string | null; endsAt?: string | null };
}

async function undated(page: Page, title: string, status: string) {
  const response = await page.request.post(`/api/${tasksSlug}`, { data: { status, title } });

  expect(response.ok()).toBe(true);

  return String((await response.json()).doc.id);
}

async function shoot(page: Page, testInfo: TestInfo, name: string) {
  const file = testInfo.outputPath(`${name}.png`);

  await page.screenshot({ path: file });
  await testInfo.attach(name, { path: file, contentType: 'image/png' });
}

async function dragBy(page: Page, x: number, y: number, dx: number) {
  await page.mouse.move(x, y);
  await page.mouse.down();

  for (const step of [0.25, 0.5, 0.75, 1]) await page.mouse.move(x + dx * step, y);

  await page.mouse.up();
}

async function pressAt(page: Page, touch: boolean, { x, y }: { x: number; y: number }) {
  if (touch) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
}

type Box = { bottom: number; id: string; left: number; right: number; top: number };

async function findOverlaps(page: Page) {
  const found = await page.locator('.frog-timeline__bar').evaluateAll((bars) =>
    bars.map((element) => {
      const content = element.querySelector('.frog-timeline__bar-content') as HTMLElement;
      const track = element.closest('.frog-timeline__track') as HTMLElement;
      const shown = getComputedStyle(content).display !== 'none';
      const box = (node: Element) => {
        const rect = node.getBoundingClientRect();

        return {
          bottom: rect.bottom,
          id: element.dataset.id ?? '',
          left: rect.left,
          right: rect.right,
          top: rect.top,
        };
      };

      return {
        boxes: shown ? [box(element), box(content)] : [box(element)],
        label: shown
          ? {
              inside:
                content.getBoundingClientRect().right <= track.getBoundingClientRect().right + 1,
              leftOfBar:
                content.getBoundingClientRect().left < element.getBoundingClientRect().left - 1,
              width: content.getBoundingClientRect().width,
            }
          : undefined,
        id: element.dataset.id ?? '',
      };
    }),
  );

  const boxes: Box[] = found.flatMap((bar) => bar.boxes);
  const overlaps = (a: Box, b: Box) =>
    a.id !== b.id &&
    a.left < b.right - 0.5 &&
    b.left < a.right - 0.5 &&
    a.top < b.bottom - 0.5 &&
    b.top < a.bottom - 0.5;

  return {
    hits: boxes.flatMap((a, index) =>
      boxes.slice(index + 1).flatMap((b) => (overlaps(a, b) ? [[a.id, b.id]] : [])),
    ),
    labels: found.filter(
      ({ label }) => label && (!label.inside || label.leftOfBar || label.width <= 28),
    ),
  };
}

test.use({ reducedMotion: 'reduce' });

test.beforeEach(async ({ page }) => {
  problems = [];

  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(message.text());
  });

  page.on('pageerror', (error) => problems.push(error.message));

  page.on('response', (response) => {
    if (response.status() >= 400) problems.push(`${response.status()} ${response.url()}`);
  });

  await page.clock.setFixedTime(now);
  expect((await page.request.post('/api/browser/reset')).ok()).toBe(true);

  for (const [key, data] of Object.entries(tasks)) {
    const response = await page.request.post(`/api/${tasksSlug}`, { data });

    expect(response.ok()).toBe(true);
    ids[key] = String(((await response.json()) as { doc: { id: string } }).doc.id);
  }
});

test.afterEach(async ({ page }) => {
  expect(problems).toEqual([]);
  expect((await page.request.post('/api/browser/reset')).ok()).toBe(true);
});

for (const { timezoneId, evening } of [
  { timezoneId: 'America/Los_Angeles', evening: 2 },
  { timezoneId: 'Asia/Tokyo', evening: 3 },
]) {
  test.describe(timezoneId, () => {
    test.use({ timezoneId });

    test('bars land on the same days as the calendar', async ({ page }, testInfo) => {
      await page.goto(timeline());
      await expect(bar(page, tasks.evening.title)).toBeVisible();
      expect(await dayOf(page, tasks.evening.title)).toBe(evening);

      const timelineDays = {
        evening: await dayOf(page, tasks.evening.title),
        plan: await dayOf(page, tasks.plan.title),
      };

      await shoot(page, testInfo, `timeline-${timezoneId.replace('/', '-')}`);

      await page.goto(calendar);
      await expect(page.locator('.frog-calendar__day-column').first()).toBeVisible();

      expect({
        evening: await calendarColumn(page, tasks.evening.title),
        plan: await calendarColumn(page, tasks.plan.title),
      }).toEqual(timelineDays);
    });
  });
}

test.describe('editing', () => {
  test.use({ timezoneId: 'America/Los_Angeles' });

  test('groups by status and shows a due-only record as one day', async ({ page }) => {
    await page.goto(timeline());

    await expect(page.locator('.frog-timeline__band-name')).toHaveText([
      'Backlog',
      'Done',
      'No value',
    ]);
    await expect(page.locator('.frog-timeline__band-count')).toHaveText(['1', '1', '1']);

    const due = await boxOf(bar(page, tasks.dueOnly.title));

    expect(Math.round(due.width / (await dayWidth(page)))).toBe(1);
    expect(await dayOf(page, tasks.dueOnly.title)).toBe(6);
  });

  test('a drag moves both dates three days and survives a reload', async ({ page }, testInfo) => {
    await page.setViewportSize({ height: 900, width: 1280 });
    await page.goto(timeline());

    const plan = bar(page, tasks.plan.title);
    const box = await boxOf(plan);
    const width = await dayWidth(page);

    await dragBy(page, box.x + box.width / 2, box.y + box.height / 2, width * 3);

    await expect
      .poll(async () => (await task(page, 'plan')).dueAt)
      .toBe(new Date(Date.parse(tasks.plan.dueAt) + 3 * DAY).toISOString());

    expect((await task(page, 'plan')).endsAt).toBe(
      new Date(Date.parse(tasks.plan.endsAt) + 3 * DAY).toISOString(),
    );

    await page.reload();
    await expect(plan).toBeVisible();
    expect(await dayOf(page, tasks.plan.title)).toBe(5);
    await expect(page).not.toHaveURL(/record=/);
    await shoot(page, testInfo, 'timeline-moved');
  });

  test('a drag offers Undo, which puts the bar back', async ({ page }) => {
    await page.setViewportSize({ height: 900, width: 1280 });
    await page.goto(timeline());

    const box = await boxOf(bar(page, tasks.plan.title));

    await dragBy(page, box.x + box.width / 2, box.y + box.height / 2, (await dayWidth(page)) * 3);

    await expect
      .poll(async () => (await task(page, 'plan')).dueAt)
      .toBe(new Date(Date.parse(tasks.plan.dueAt) + 3 * DAY).toISOString());

    await page
      .locator('.payload-toast-item.fb-undo-toast', { hasText: `Moved ${tasks.plan.title}` })
      .getByRole('button', { name: 'Undo' })
      .click();

    await expect.poll(async () => (await task(page, 'plan')).dueAt).toBe(tasks.plan.dueAt);
    expect((await task(page, 'plan')).endsAt).toBe(tasks.plan.endsAt);
  });

  test('dragging the right edge changes only the end', async ({ page }) => {
    await page.goto(timeline());

    const plan = bar(page, tasks.plan.title);

    await plan.hover();

    const handle = await boxOf(plan.locator('[data-edge="end"]'));
    const width = await dayWidth(page);

    await dragBy(page, handle.x + handle.width / 2, handle.y + handle.height / 2, width);

    await expect
      .poll(async () => (await task(page, 'plan')).endsAt)
      .toBe(new Date(Date.parse(tasks.plan.endsAt) + DAY).toISOString());

    expect((await task(page, 'plan')).dueAt).toBe(tasks.plan.dueAt);

    await page.reload();
    expect(Math.round((await boxOf(plan)).width / width)).toBe(4);
  });

  test('dragging a due-only record’s free edge fills in its start', async ({ page }) => {
    await page.goto(timeline());

    const due = bar(page, tasks.dueOnly.title);

    await due.hover();

    const handle = await boxOf(due.locator('[data-edge="start"]'));

    await dragBy(
      page,
      handle.x + handle.width / 2,
      handle.y + handle.height / 2,
      -2 * (await dayWidth(page)),
    );

    await expect
      .poll(async () => (await task(page, 'dueOnly')).dueAt)
      .toBe(new Date(Date.parse(tasks.dueOnly.endsAt) - 2 * DAY).toISOString());

    expect((await task(page, 'dueOnly')).endsAt).toBe(tasks.dueOnly.endsAt);
  });

  test('hovering a bar shows its full title, dates and defaultFields in a card', async ({
    page,
  }) => {
    await page.setViewportSize({ height: 900, width: 1280 });
    await page.goto(timeline());
    await bar(page, tasks.plan.title).hover();

    const card = page.getByRole('tooltip');

    await expect(card).toContainText(tasks.plan.title);
    await expect(card).toContainText('3 days');
    await expect(card).toContainText('Backlog');
    await expect(bar(page, tasks.plan.title)).toHaveAttribute('aria-describedby', /.+/);
    await expect(page.locator('.frog-timeline__scale-hover')).toHaveCount(1);

    await page.mouse.move(5, 5);
    await expect(card).toHaveCount(0);

    await bar(page, tasks.evening.title).focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');

    const focused = await page.evaluate(() => document.activeElement?.textContent ?? '');

    await expect(page.getByRole('tooltip')).toContainText(focused);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('tooltip')).toHaveCount(0);
  });

  test('one now line runs across every band, with a pill in the header', async ({ page }) => {
    await page.goto(timeline('week'));
    await expect(bar(page, tasks.plan.title)).toBeVisible();
    await expect(page.locator('.frog-timeline__band-label')).toHaveCount(3);
    await expect(page.locator('.frog-timeline__now')).toHaveCount(1);
    await expect(page.locator('.frog-timeline__now-pill')).toHaveText('8');

    const line = await boxOf(page.locator('.frog-timeline__now'));
    const tracks = page.locator('.frog-timeline__track');
    const first = await boxOf(tracks.first());
    const last = await boxOf(tracks.last());

    expect(line.y).toBeLessThanOrEqual(first.y + 1);
    expect(line.y + line.height).toBeGreaterThanOrEqual(last.y + last.height - 1);
  });

  test('clicking a bar opens the record panel', async ({ page }) => {
    await page.goto(timeline());
    await bar(page, tasks.evening.title).click();

    await expect(page).toHaveURL(new RegExp(`record=${ids.evening}`));
    await expect(page.locator('.fb-record-panel')).toBeVisible();
    await expect(bar(page, tasks.evening.title)).toHaveClass(/fb-record--selected/);
  });

  test('clicking another bar switches the panel, and j steps to the next bar', async ({ page }) => {
    await page.goto(timeline());
    await bar(page, tasks.evening.title).click();
    await expect(page).toHaveURL(new RegExp(`record=${ids.evening}`));

    await bar(page, tasks.plan.title).click();

    await expect(page).toHaveURL(new RegExp(`record=${ids.plan}`));
    await expect(page.locator('.fb-record-panel')).toBeVisible();
    await expect(bar(page, tasks.plan.title)).toHaveAttribute('data-record-id', ids.plan);

    const order = await page
      .locator('.frog-timeline__bar[data-record-id]')
      .evaluateAll((bars) => bars.map((element) => (element as HTMLElement).dataset.recordId));

    const next = order[order.indexOf(ids.plan) + 1];

    await page.locator('.fb-record-panel').focus();
    await page.keyboard.press('j');

    await expect(page).toHaveURL(new RegExp(`record=${next}`));
  });

  for (const { scale, touch, width } of [
    { scale: 'month', touch: false, width: 1440 },
    { scale: 'month', touch: false, width: 390 },
    { scale: 'week', touch: true, width: 1440 },
    { scale: 'week', touch: true, width: 390 },
  ]) {
    test.describe(`${scale} scale, ${touch ? 'touch' : 'mouse'}, ${width}px`, () => {
      test.use({ hasTouch: touch, isMobile: touch, viewport: { height: 900, width } });

      test('the middle of a one-day bar is the bar, so a click opens it', async ({ page }) => {
        const start = timelineStart(now, scale === 'week' ? 'day' : scale);
        await page.goto(`/collections/${tasksSlug}/timeline?mode=${scale}&date=${start}`);

        const target = bar(page, tasks.dueOnly.title);
        await target.scrollIntoViewIfNeeded();
        const box = await boxOf(target);
        const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
        const hit = await target.evaluate((element, { x, y }) => {
          const found = document.elementFromPoint(x, y);

          return element.contains(found) && !found?.closest('.frog-timeline__resize');
        }, center);

        expect(hit).toBe(true);

        await pressAt(page, touch, center);

        await expect(page).toHaveURL(new RegExp(`record=${ids.dueOnly}`));
      });
    });
  }

  test.describe('touch', () => {
    test.use({ hasTouch: true, isMobile: true, viewport: { height: 900, width: 1024 } });

    test('on a tablet, dragging the end handle with a finger changes only the end', async ({
      page,
    }) => {
      await page.goto(timeline());

      const plan = bar(page, tasks.plan.title);
      await plan.scrollIntoViewIfNeeded();
      const box = await boxOf(plan);
      const width = await dayWidth(page);
      const session = await page.context().newCDPSession(page);
      const y = box.y + box.height / 2;
      const touch = (type: 'touchEnd' | 'touchMove' | 'touchStart', x: number) =>
        session.send('Input.dispatchTouchEvent', {
          touchPoints: type === 'touchEnd' ? [] : [{ radiusX: 10, radiusY: 10, x, y }],
          type,
        });

      const x = box.x + box.width - 4;
      await touch('touchStart', x);

      for (const step of [0.25, 0.5, 0.75, 1]) await touch('touchMove', x + width * step);

      await touch('touchEnd', x + width);

      await expect
        .poll(async () => (await task(page, 'plan')).endsAt)
        .toBe(new Date(Date.parse(tasks.plan.endsAt) + DAY).toISOString());

      expect((await task(page, 'plan')).dueAt).toBe(tasks.plan.dueAt);
    });
  });

  test('switches mode around the middle day and steps half a track from the header', async ({
    page,
  }) => {
    const label = page.locator('.frog-calendar__header strong');

    await page.goto(timeline());
    await expect(label).toHaveText('Sep 6 – Sep 26, 2026');

    await page.getByRole('button', { name: 'Next' }).click();
    await expect(label).toHaveText('Sep 13 – Oct 3, 2026');
    await expect(bar(page, tasks.plan.title)).toHaveCount(0);
    await expect(bar(page, tasks.dueOnly.title)).toHaveCount(0);

    await page.getByRole('button', { name: 'Month' }).click();
    await expect(page).toHaveURL(/mode=month/);
    await expect(label).toHaveText('Jun 23 – Dec 22, 2026');

    await page.getByRole('button', { name: 'Week' }).click();
    await expect(label).toHaveText('Aug 25 – Oct 19, 2026');

    await page.getByRole('button', { name: 'Today' }).click();
    await expect(page).toHaveURL(/date=2026-08-11/);

    await expect(async () => {
      await page.goto(`/collections/${tasksSlug}/timeline`);

      await expect(label).toHaveText('Aug 11 – Oct 5, 2026', { timeout: 1_000 });
    }).toPass();
  });

  test('the top header row keeps its week at the left edge while the track scrolls', async ({
    page,
  }) => {
    await page.setViewportSize({ height: 844, width: 390 });
    await page.goto(timeline('week'));

    const week = page.locator('.frog-timeline__scale-row--top .frog-timeline__tick-label').first();
    const scroll = page.locator('.frog-timeline__scroll');

    await expect(week).toHaveText(/^Aug 23\s–\s29, 2026$/);

    const before = await boxOf(week);

    await scroll.evaluate((element) => {
      element.scrollLeft = 40;
    });

    await expect.poll(async () => Math.round((await boxOf(week)).x)).toBe(Math.round(before.x));
    await expect(
      page.locator('.frog-timeline__scale-row--bottom .frog-timeline__tick'),
    ).toHaveCount(56);
  });

  test('Fit on an empty range jumps to the next upcoming tasks at week', async ({ page }) => {
    await page.goto(`/collections/${tasksSlug}/timeline?mode=month&date=2027-03-01`);
    await expect(bar(page, tasks.plan.title)).toHaveCount(0);

    await page.getByRole('button', { name: 'Fit to tasks' }).click();
    await expect(page).toHaveURL(/mode=week/);
    await expect(page).toHaveURL(/date=2026-08-30/);
    await expect(bar(page, tasks.plan.title)).toBeVisible();
  });

  test('a fresh visit opens on the upcoming work with about 200px before it', async ({ page }) => {
    const today = new Date();
    const at = (days: number) =>
      new Date(
        Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + days, 17),
      );

    await page.request.post('/api/browser/reset');

    for (const [title, days] of [
      ['Far kickoff', 90],
      ['Far review', 94],
    ] as const) {
      const response = await page.request.post(`/api/${tasksSlug}`, {
        data: { dueAt: at(days).toISOString(), endsAt: at(days).toISOString(), title },
      });

      expect(response.ok()).toBe(true);
    }

    await page.goto(`/collections/${tasksSlug}/timeline`);

    await expect(page.getByRole('button', { name: 'Week' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(bar(page, 'Far kickoff')).toBeVisible();

    const track = await boxOf(page.locator('.frog-timeline__track').first());
    const kickoff = await boxOf(bar(page, 'Far kickoff'));

    expect(kickoff.x - track.x).toBeGreaterThan(180);
    expect(kickoff.x - track.x).toBeLessThan(260);
  });

  test('at 390px the track scrolls inside the view and band names stay pinned', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ height: 844, width: 390 });
    await page.goto(timeline('week'));

    const scroll = page.locator('.frog-timeline__scroll');
    const label = page.locator('.frog-timeline__band-label').first();

    await expect(label).toBeVisible();
    await expect(page.locator('.frog-timeline')).not.toHaveAttribute('aria-busy', 'true');
    const before = await boxOf(label);

    expect(await scroll.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(
      true,
    );

    await scroll.evaluate((element) => {
      element.scrollLeft = 400;
    });

    expect(await scroll.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
    expect((await boxOf(label)).x).toBe(before.x);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      ),
    ).toBe(true);

    await shoot(page, testInfo, 'timeline-390');
  });
});

test.describe('bands', () => {
  test.use({ timezoneId: 'America/Los_Angeles' });

  const preferenceKey = `collection-${tasksSlug}-view-timeline`;
  const saved = async (page: Page) => {
    const response = await page.request.get(`/api/payload-preferences/${preferenceKey}`);

    return ((await response.json()) as { value?: Record<string, unknown> }).value ?? {};
  };

  const track = (page: Page, index: number) => page.locator('.frog-timeline__track').nth(index);

  test('a folded band keeps its count and a strip of its days, and survives a reload', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ height: 900, width: 1280 });
    await page.goto(timeline());
    await expect(bar(page, tasks.plan.title)).toBeVisible();

    await page.getByRole('button', { name: 'Collapse Backlog' }).click();

    await expect(bar(page, tasks.plan.title)).toHaveCount(0);
    await expect(track(page, 0).locator('.frog-timeline__density')).toHaveCount(1);
    expect((await boxOf(track(page, 0))).height).toBe(32);
    await expect(page.locator('.frog-timeline__band-count').first()).toHaveText('1');
    await expect.poll(async () => (await saved(page)).collapsed).toEqual(['string:backlog']);
    await shoot(page, testInfo, 'timeline-band-collapsed');

    await page.reload();

    await expect(page.getByRole('button', { name: 'Expand Backlog' })).toBeVisible();
    await expect(bar(page, tasks.plan.title)).toHaveCount(0);

    await track(page, 0).click();

    await expect(bar(page, tasks.plan.title)).toBeVisible();
    await expect.poll(async () => (await saved(page)).collapsed).toEqual([]);
  });

  test('Collapse all and Expand all in the view menu fold every band', async ({ page }) => {
    await page.goto(timeline());
    await expect(bar(page, tasks.plan.title)).toBeVisible();

    await page
      .getByRole('navigation', { name: 'Collection views' })
      .getByRole('button', { name: 'View menu' })
      .click();

    await page.getByRole('menuitem', { name: 'Collapse all' }).click();

    await expect(page.locator('.frog-timeline__bar')).toHaveCount(0);
    await expect(page.locator('.frog-timeline__band-label--collapsed')).toHaveCount(3);

    await page
      .getByRole('navigation', { name: 'Collection views' })
      .getByRole('button', { name: 'View menu' })
      .click();

    await page.getByRole('menuitem', { name: 'Expand all' }).click();

    await expect(page.locator('.frog-timeline__band-label--collapsed')).toHaveCount(0);
    await expect(bar(page, tasks.plan.title)).toBeVisible();
  });

  test('names sit in the left column, bars in the right, and the column edge stays put while scrolling', async ({
    page,
  }) => {
    await page.setViewportSize({ height: 900, width: 1280 });
    await page.goto(timeline('week'));
    await expect(page.locator('.frog-timeline__band-count').first()).toBeVisible();

    const corner = await boxOf(page.locator('.frog-timeline__corner'));
    const scale = await boxOf(page.locator('.frog-timeline__scale'));
    const label = await boxOf(page.locator('.frog-timeline__band-label').first());
    const lane = await boxOf(track(page, 0));

    expect(scale.y).toBe(corner.y);
    expect(scale.x).toBe(corner.x + corner.width);
    expect(label.x).toBe(corner.x);
    expect(label.y).toBe(corner.y + corner.height);
    expect(lane.x).toBe(label.x + label.width);
    expect(lane.y).toBe(label.y);

    const edge = page.locator('.frog-timeline__band-resizer');
    const before = (await boxOf(edge)).x;

    expect(before).toBeCloseTo(label.x + label.width - 3, 0);

    await page.locator('.frog-timeline__scroll').evaluate((element) => {
      element.scrollLeft = 400;
    });

    await expect.poll(async () => (await boxOf(edge)).x).toBeCloseTo(before, 0);
  });

  test('the band column resizes between 160 and 480px, persists, and resets on double-click', async ({
    page,
  }) => {
    await page.setViewportSize({ height: 900, width: 1280 });
    await page.goto(timeline());
    await expect(bar(page, tasks.plan.title)).toBeVisible();

    const label = page.locator('.frog-timeline__band-label').first();
    const handle = page.locator('.frog-timeline__band-resizer');

    expect((await boxOf(label)).width).toBe(200);

    const box = await boxOf(handle);

    await page.mouse.move(box.x + 3, box.y + 60);
    await page.mouse.down();
    await page.mouse.move(box.x + 403, box.y + 60, { steps: 4 });
    await page.mouse.up();

    expect((await boxOf(label)).width).toBe(480);
    await expect.poll(async () => (await saved(page)).bandWidth).toBe(480);

    await page.reload();
    await expect(bar(page, tasks.plan.title)).toBeVisible();
    expect((await boxOf(label)).width).toBe(480);

    await handle.dblclick();

    expect((await boxOf(label)).width).toBe(200);
    await expect.poll(async () => (await saved(page)).bandWidth).toBeUndefined();
  });

  test('with 800 tasks only the bars near the screen are drawn, a tall band keeps its name in view, and a drag still lands', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ height: 1000, width: 1280 });

    const first = Date.parse(`${timelineStart(now, 'week')}T18:00:00.000Z`);
    const many = Array.from({ length: 800 }, (_, index) => ({
      status: 'backlog',
      title: `Load ${index}`,
      dueAt: new Date(first + (index % 50) * DAY).toISOString(),
      endsAt: new Date(first + ((index % 50) + 2 + (index % 4)) * DAY).toISOString(),
    }));

    for (let index = 0; index < many.length; index += 50) {
      const results = await Promise.all(
        many
          .slice(index, index + 50)
          .map((data) => page.request.post(`/api/${tasksSlug}`, { data })),
      );

      expect(results.every((response) => response.ok())).toBe(true);
    }

    await page.goto(timeline('week'));
    await expect(page.locator('.frog-timeline__band-count').first()).toHaveText('801');
    await expect(bar(page, 'Load 0')).toBeVisible();

    expect(await page.locator('.frog-timeline__bar').count()).toBeLessThan(250);

    const scroll = page.locator('.frog-timeline__scroll');
    const head = page.locator('.frog-timeline__band-head').first();

    await scroll.evaluate((element) => {
      element.scrollTop = 1500;
    });

    await expect
      .poll(async () => (await boxOf(head)).y - (await boxOf(scroll)).y)
      .toBeCloseTo(54, 0);
    await expect(page.locator('.frog-timeline__bar').first()).toBeVisible();
    expect(await page.locator('.frog-timeline__bar').count()).toBeLessThan(250);

    await scroll.evaluate((element) => {
      element.scrollTop = 0;
    });

    const target = bar(page, 'Load 0');

    await expect(target).toBeVisible();

    const box = await boxOf(target);
    const width = (await boxOf(track(page, 0))).width / 56;

    await dragBy(page, box.x + 10, box.y + box.height / 2, width * 2);

    await expect
      .poll(
        async () =>
          (
            await page.request
              .get(`/api/${tasksSlug}?where[title][equals]=Load 0`)
              .then((r) => r.json())
          ).docs[0].dueAt,
      )
      .toBe(new Date(first + 2 * DAY).toISOString());
  });
});

test.describe('search', () => {
  test.use({ timezoneId: 'America/Los_Angeles' });

  const searchBox = (page: Page) =>
    page
      .locator('main.collection-view')
      .getByPlaceholder(/search/i)
      .first();

  const views = {
    calendar: {
      item: (page: Page, title: string) =>
        page
          .locator('.frog-calendar__event', { has: page.getByText(title, { exact: true }) })
          .first(),
      path: calendar,
    },
    timeline: { item: bar, path: timeline('week') },
  };

  for (const [view, { item, path }] of Object.entries(views)) {
    test(`the ${view} search box narrows the records in the range`, async ({ page }) => {
      const requests: string[] = [];

      page.on('request', (request) => {
        if (request.url().includes(`/api/${tasksSlug}?`)) requests.push(request.url());
        if (request.headers()['x-http-method-override'] === 'GET') {
          requests.push(decodeURIComponent(request.postData() ?? ''));
        }
      });

      await page.goto(path);
      await expect(item(page, tasks.plan.title)).toBeVisible();
      await expect(item(page, tasks.evening.title)).toBeVisible();

      await searchBox(page).fill('launch');
      await page.waitForURL(/search=launch/);
      await expect(item(page, tasks.evening.title)).toHaveCount(0);
      await expect(item(page, tasks.plan.title)).toBeVisible();

      expect(requests.filter((query) => query.includes('[like]=launch')).length).toBeGreaterThan(0);
      expect(requests.filter((query) => /(^|[?&])search=/.test(query))).toEqual([]);
      expect(requests.filter((query) => query.includes(`/api/${tasksSlug}?`))).toEqual([]);

      await searchBox(page).fill('');
      await expect(item(page, tasks.evening.title)).toBeVisible();
    });
  }

  for (const [view, { item, path }] of Object.entries(views)) {
    test(`the ${view} still narrows when the search index ranks 300+ records`, async ({ page }) => {
      test.setTimeout(90_000);

      for (let batch = 0; batch < 302; batch += 25) {
        await Promise.all(
          Array.from({ length: Math.min(25, 302 - batch) }, (_, index) =>
            page.request.post(`/api/${tasksSlug}`, {
              data: { dueAt: '2025-01-06T16:00:00.000Z', title: `Standup ${batch + index}` },
            }),
          ),
        );
      }

      await page.request.patch(`/api/${tasksSlug}/${ids.evening}`, {
        data: { title: 'Evening standup' },
      });

      await page.goto(path);
      await expect(item(page, tasks.plan.title)).toBeVisible();

      await searchBox(page).fill('standup');
      await page.waitForURL(/search=standup/);
      await expect(item(page, tasks.plan.title)).toHaveCount(0);
      await expect(item(page, 'Evening standup')).toBeVisible();
    });
  }

  test("search matches a field of the collection's search index, not only the title", async ({
    page,
  }) => {
    await page.request.patch(`/api/${tasksSlug}/${ids.evening}`, {
      data: { notes: 'Pricing questions for the standup' },
    });

    await page.goto(`${timeline('week')}&search=pricing`);
    await expect(bar(page, tasks.evening.title)).toBeVisible();
    await expect(bar(page, tasks.plan.title)).toHaveCount(0);
  });
});

test.describe('readable bars', () => {
  test.use({ timezoneId: 'America/Los_Angeles', viewport: { height: 900, width: 1280 } });

  const cluster = [
    'Kickoff: Support handbook v2',
    'Team lunch',
    'Deploy freeze window',
    'Submit expense reports',
    'Retro',
  ];

  test.beforeEach(async ({ page }) => {
    for (const [index, title] of cluster.entries()) {
      const day = new Date(Date.parse('2026-09-07T17:00:00.000Z') + (index % 3) * DAY);

      await page.request.post(`/api/${tasksSlug}`, {
        data: {
          dueAt: day.toISOString(),
          endsAt: day.toISOString(),
          status: index === 4 ? 'done' : 'backlog',
          title,
        },
      });
    }
  });

  for (const scale of ['week', 'month']) {
    test(`no two labels or bars overlap at ${scale} scale`, async ({ page }, testInfo) => {
      await page.goto(timeline(scale));
      await expect(bar(page, 'Team lunch')).toBeVisible();

      const { hits, labels } = await findOverlaps(page);

      expect(hits).toEqual([]);
      expect(labels).toEqual([]);
      await shoot(page, testInfo, `timeline-labels-${scale}`);
    });
  }

  test('one-day items are solid chips one day wide', async ({ page }) => {
    await page.goto(timeline('week'));

    const chip = bar(page, 'Team lunch');

    await expect(chip).toHaveAttribute('data-label-outside', 'end');
    expect(await chip.evaluate((element) => getComputedStyle(element).backgroundColor)).not.toMatch(
      /rgba\(.*, 0\)/,
    );
    expect((await boxOf(chip)).width).toBeLessThanOrEqual(24);
  });

  test('an uncoloured chip keeps 3:1 contrast with the dark band background', async ({ page }) => {
    await setAdminTheme(page, 'dark');
    await page.goto(timeline('week'));

    const chip = bar(page, 'Team lunch');

    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(chip).toHaveAttribute('data-label-outside', 'end');

    const background = await shownBackground(page.locator('.frog-timeline__track').first());
    const fill = flatten(await readBackground(chip), background);

    expect(contrast({ text: fill, background })).toBeGreaterThanOrEqual(3);
  });

  test('a long bar keeps its title at the visible edge while its start scrolls off', async ({
    page,
  }) => {
    await page.request.post(`/api/${tasksSlug}`, {
      data: {
        dueAt: '2026-08-31T17:00:00.000Z',
        endsAt: '2026-09-27T17:00:00.000Z',
        title: 'Four weeks',
      },
    });

    await page.goto(timeline('week'));

    const long = bar(page, 'Four weeks');
    const title = long.locator('.frog-timeline__bar-content');
    const scroll = page.locator('.frog-timeline__scroll');

    await expect(long).toHaveAttribute('data-long', '');

    await scroll.evaluate((element) => {
      element.scrollLeft = 400;
    });

    const visibleLeft = await page.evaluate(() => {
      const box = document.querySelector('.frog-timeline__scroll')?.getBoundingClientRect();
      const label = document.querySelector('.frog-timeline__band-label')?.getBoundingClientRect();

      return (box?.left ?? 0) + (label?.width ?? 0);
    });

    const titleBox = await boxOf(title);
    const barBox = await boxOf(long);

    expect(barBox.x).toBeLessThan(visibleLeft);
    expect(Math.abs(titleBox.x - (visibleLeft + 8))).toBeLessThanOrEqual(1);
    expect(titleBox.x).toBeLessThanOrEqual(barBox.x + barBox.width - 100 + 1);
  });
});

test.describe('create (310)', () => {
  const doneTrack = (page: Page) => page.locator('.frog-timeline__track').nth(1);

  const created = async (page: Page) => {
    const response = await page.request.get(
      `/api/${tasksSlug}?where[title][equals]=Made on the timeline&limit=5`,
    );

    return (
      (await response.json()) as {
        docs: { dueAt?: string; endsAt?: string; status?: string }[];
      }
    ).docs;
  };

  test('at Week, hovering shows a 5-day ghost and a click opens the form with the dates and band', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ height: 900, width: 1280 });
    await page.goto(timeline('week'));
    await expect(bar(page, tasks.plan.title)).toBeVisible();

    const lane = await boxOf(doneTrack(page));
    const width = lane.width / 56;
    const at = { x: lane.x + width * 10.5, y: lane.y + 12 };

    await page.mouse.move(at.x, at.y);

    const ghost = page.locator('.frog-timeline__ghost[data-kind="hover"]');

    await expect(ghost).toBeVisible();
    expect(Math.round(((await boxOf(ghost)).width + 4) / width)).toBe(5);
    await shoot(page, testInfo, 'timeline-create-hover');

    await page.mouse.click(at.x, at.y);

    const panel = page.locator('.fb-record-panel');

    await expect(panel).toBeVisible();
    await expect(panel.locator('#field-status')).toContainText('Done');
    await expect(page.locator('.frog-timeline__ghost[data-kind="placeholder"]')).toBeVisible();
    await shoot(page, testInfo, 'timeline-create-form');

    await panel.locator('#field-title').fill('Made on the timeline');
    await panel.locator('.fb-record-panel-header__save').click();

    await expect.poll(async () => (await created(page)).length).toBe(1);

    const [doc] = await created(page);
    const first = timelineStart(now, 'week');
    const day = (offset: number) =>
      new Date(Date.parse(`${first}T12:00:00Z`) + offset * DAY).toISOString().slice(0, 10);

    expect(doc.status).toBe('done');
    expect(doc.dueAt?.slice(0, 10)).toBe(day(10));
    expect(doc.endsAt?.slice(0, 10)).toBe(day(14));
    await expect(page.locator('.frog-timeline__ghost[data-kind="placeholder"]')).toHaveCount(0);
  });

  test('a drag across three days opens the form with a 3-day range, and cancel leaves nothing', async ({
    page,
  }) => {
    await page.setViewportSize({ height: 900, width: 1280 });
    await page.goto(timeline());
    await expect(bar(page, tasks.plan.title)).toBeVisible();

    const lane = await boxOf(doneTrack(page));
    const width = lane.width / 21;
    const y = lane.y + 12;

    await dragBy(page, lane.x + width * 14.5, y, width * 2);

    const panel = page.locator('.fb-record-panel');

    await expect(panel).toBeVisible();

    const placeholder = page.locator('.frog-timeline__ghost[data-kind="placeholder"]');

    expect(Math.round(((await boxOf(placeholder)).width + 4) / width)).toBe(3);

    await page.keyboard.press('Escape');

    await expect
      .poll(() => page.evaluate(() => document.activeElement?.matches('input, textarea') ?? false))
      .toBe(false);

    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(placeholder).toHaveCount(0);
    expect(await created(page)).toEqual([]);
  });

  test('the title beside a short bar is not empty track: no ghost, and a click there creates nothing', async ({
    page,
  }) => {
    await page.setViewportSize({ height: 900, width: 1280 });
    await page.goto(timeline('week'));

    const chip = bar(page, 'Evening review');

    await expect(chip).toHaveAttribute('data-label-outside', 'end');

    const title = await boxOf(chip.locator('.frog-timeline__bar-content'));

    await page.mouse.move(title.x + title.width / 2, title.y + title.height / 2);
    await expect(page.locator('.frog-timeline__ghost')).toHaveCount(0);
    await page.mouse.click(title.x + title.width / 2, title.y + title.height / 2);
    await expect(page.locator('.fb-record-panel')).toHaveCount(0);
  });

  test('with the form open, a click on empty track closes it and creates nothing', async ({
    page,
  }) => {
    await page.goto(timeline());
    await bar(page, tasks.plan.title).click();

    const panel = page.locator('.fb-record-panel');

    await expect(panel).toBeVisible();

    const lane = await boxOf(doneTrack(page));

    await page.mouse.click(lane.x + 20, lane.y + 12);

    await expect(page).not.toHaveURL(/record=/);
    await expect(page.locator('.frog-timeline__ghost[data-kind="placeholder"]')).toHaveCount(0);
  });
});

test.describe('unscheduled tray (308)', () => {
  const read = async (page: Page, id: string) =>
    (await (await page.request.get(`/api/${tasksSlug}/${id}`)).json()) as {
      dueAt?: string | null;
      endsAt?: string | null;
      status?: string | null;
    };

  test('lists undated tasks by band; a drag onto another band schedules it there, and Undo puts it back', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ height: 900, width: 1280 });
    const id = await undated(page, 'Plan hiring', 'backlog');

    await undated(page, 'Draft the FAQ', 'backlog');
    await undated(page, 'Pick a status page', 'done');
    await page.goto(timeline('week'));
    await expect(bar(page, tasks.plan.title)).toBeVisible();

    const toggle = page.locator('.frog-tray-toggle');

    await expect(toggle).toHaveText('Unscheduled (3)');
    await toggle.click();

    const tray = page.locator('.frog-tray');

    await expect(tray.locator('h3')).toHaveText(['Backlog', 'Done']);
    await expect(tray.locator('.frog-tray__row')).toHaveCount(3);
    await shoot(page, testInfo, 'timeline-tray');

    const row = await boxOf(tray.locator('.frog-tray__row', { hasText: 'Plan hiring' }));
    const lane = await boxOf(page.locator('.frog-timeline__track').nth(1));
    const width = lane.width / 56;
    const patches: string[] = [];

    page.on('request', (request) => {
      if (request.method() === 'PATCH') patches.push(request.postData() ?? '');
    });

    await page.mouse.move(row.x + 40, row.y + row.height / 2);
    await page.mouse.down();
    await page.mouse.move(row.x + 20, row.y + row.height / 2, { steps: 3 });
    await page.mouse.move(lane.x + width * 10.5, lane.y + 12, { steps: 8 });
    await expect(tray).toHaveClass(/frog-tray--collapsed/);
    await expect(page.locator('.frog-timeline__ghost[data-kind="draw"]')).toBeVisible();
    await page.mouse.up();

    await expect(toggle).toHaveText('Unscheduled (2)');
    await expect(bar(page, 'Plan hiring')).toBeVisible();

    const first = timelineStart(now, 'week');
    const day = (offset: number) =>
      new Date(Date.parse(`${first}T12:00:00Z`) + offset * DAY).toISOString().slice(0, 10);

    await expect.poll(async () => (await read(page, id)).status).toBe('done');

    const saved = await read(page, id);

    expect(saved.dueAt?.slice(0, 10)).toBe(day(10));
    expect(saved.endsAt?.slice(0, 10)).toBe(day(14));
    expect(JSON.parse(patches[0])).toMatchObject({ status: 'done' });
    expect(Object.keys(JSON.parse(patches[0])).sort()).toEqual(['dueAt', 'endsAt', 'status']);

    await page
      .locator('.payload-toast-item.fb-undo-toast', { hasText: 'Scheduled Plan hiring' })
      .getByRole('button', { name: 'Undo' })
      .click();

    await expect.poll(async () => (await read(page, id)).status).toBe('backlog');
    expect((await read(page, id)).dueAt ?? null).toBeNull();
    await expect(toggle).toHaveText('Unscheduled (3)');
    await expect(bar(page, 'Plan hiring')).toHaveCount(0);
  });

  test('search narrows the count, and with nothing undated there is no button', async ({
    page,
  }) => {
    await undated(page, 'Plan hiring', 'backlog');
    await page.goto(timeline('week'));
    await expect(page.locator('.frog-tray-toggle')).toHaveText('Unscheduled (1)');

    await page.goto(`${timeline('week')}&search=launch`);
    await expect(bar(page, tasks.plan.title)).toBeVisible();
    await expect(page.locator('.frog-tray-toggle')).toHaveCount(0);
  });

  test('opens by itself once when the range has nothing dated, and not again after closing', async ({
    page,
  }) => {
    await undated(page, 'Plan hiring', 'backlog');
    await page.goto(`/collections/${tasksSlug}/timeline?mode=week&date=2027-03-07`);

    const tray = page.locator('.frog-tray');

    await expect(tray).toBeVisible();
    await tray.getByRole('button', { name: 'Close' }).click();
    await expect(tray).toHaveCount(0);

    await page.reload();
    await expect(page.locator('.frog-tray-toggle')).toHaveText('Unscheduled (1)');
    await expect(tray).toHaveCount(0);
  });
});

test.describe('phone (314)', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { height: 844, width: 390 } });

  test('opens at Day with 7 days, band names as full-width headers, one scroll area', async ({
    page,
  }, testInfo) => {
    await undated(page, 'Pick a status page', 'done');
    await page.goto(`/collections/${tasksSlug}/timeline?date=${timelineStart(now, 'day')}`);
    await expect(page.locator('.frog-timeline__band-label').first()).toBeVisible();

    const scroll = page.locator('.frog-timeline__scroll');
    const label = page.locator('.frog-timeline__band-label').first();
    const lane = page.locator('.frog-timeline__track').first();

    expect((await boxOf(label)).width).toBeGreaterThanOrEqual((await boxOf(scroll)).width - 2);
    expect((await boxOf(lane)).y).toBeGreaterThan((await boxOf(label)).y);
    expect((await boxOf(lane)).width / 7).toBeGreaterThanOrEqual(40);
    await expect(page.locator('.frog-calendar__header strong')).toHaveText('Sep 6 – 12');
    await expect(page.locator('.frog-calendar__mode-menu option:checked')).toHaveText('Day');
    await expect(page.locator('.frog-tray-toggle')).toHaveAccessibleName('Unscheduled (1)');
    const toggle = await boxOf(page.locator('.frog-tray-toggle'));

    expect(toggle.x + toggle.width).toBeLessThanOrEqual(390);
    expect((await boxOf(page.locator('.frog-calendar__header'))).height).toBeLessThanOrEqual(60);
    await expect
      .poll(() =>
        page.evaluate(
          () => document.documentElement.scrollHeight - document.documentElement.clientHeight,
        ),
      )
      .toBeLessThanOrEqual(1);

    await shoot(page, testInfo, 'timeline-phone');
  });

  test('opening with no date or mode shows the record that runs today', async ({ page }) => {
    const today = new Date().toISOString().slice(0, 10);

    await page.request.post('/api/browser/reset');

    const response = await page.request.post(`/api/${tasksSlug}`, {
      data: {
        status: 'backlog',
        dueAt: `${today}T16:00:00.000Z`,
        endsAt: new Date(Date.parse(`${today}T18:00:00.000Z`) + 2 * DAY).toISOString(),
        title: 'Runs today',
      },
    });

    expect(response.ok()).toBe(true);
    await page.goto(`/collections/${tasksSlug}/timeline`);

    const shown = bar(page, 'Runs today');

    await expect(shown).toBeVisible();

    const lane = await boxOf(page.locator('.frog-timeline__track').first());
    const box = await boxOf(shown);

    expect(box.y - lane.y).toBeLessThan(40);
    expect(box.x).toBeGreaterThanOrEqual(lane.x);
    expect(box.x).toBeLessThan(lane.x + lane.width);
  });

  test('a bar and its handles let a sideways swipe scroll, as the empty track does', async ({
    page,
  }) => {
    await page.goto(timeline());

    const plan = bar(page, tasks.plan.title);
    const actions = await plan.evaluate((element) => ({
      bar: getComputedStyle(element).touchAction,
      handle: getComputedStyle(element.querySelector('[data-edge="end"]') as Element).touchAction,
      track: getComputedStyle(element.closest('.frog-timeline__track') as Element).touchAction,
    }));

    expect(actions).toEqual({ bar: 'auto', handle: 'auto', track: 'auto' });
    await expect(plan.locator('[data-edge="end"]')).toBeHidden();
  });

  test('a swipe across a bar scrolls and never moves it', async ({ page }) => {
    await page.goto(timeline('week'));

    const plan = bar(page, tasks.plan.title);
    const scroll = page.locator('.frog-timeline__scroll');

    await plan.scrollIntoViewIfNeeded();

    const scrolled = await scroll.evaluate((element) => element.scrollLeft);

    const box = await boxOf(plan);
    const session = await page.context().newCDPSession(page);
    const y = box.y + box.height / 2;
    const touch = (type: 'touchEnd' | 'touchMove' | 'touchStart', x: number) =>
      session.send('Input.dispatchTouchEvent', {
        touchPoints: type === 'touchEnd' ? [] : [{ radiusX: 10, radiusY: 10, x, y }],
        type,
      });

    const x = box.x + box.width / 2;

    await touch('touchStart', x);

    for (const step of [20, 40, 60, 80]) await touch('touchMove', x - step);

    await touch('touchEnd', x - 80);

    await expect
      .poll(() => scroll.evaluate((element) => element.scrollLeft))
      .toBeGreaterThan(scrolled);
    expect(await task(page, 'plan')).toMatchObject({
      dueAt: tasks.plan.dueAt,
      endsAt: tasks.plan.endsAt,
    });
  });
});
