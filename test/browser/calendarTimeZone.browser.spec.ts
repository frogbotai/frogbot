import { expect, type Locator, type Page, test, type TestInfo } from '@playwright/test';

import { tasksSlug } from './fixtures/question/shared';

const now = '2026-09-08T21:30:00.000Z';
const calendar = (mode: string) => `/collections/${tasksSlug}/calendar?mode=${mode}&date=${now}`;

const tasks = {
  standup: {
    status: 'done',
    title: 'Standup',
    dueAt: '2026-09-08T16:00:00.000Z',
    endsAt: '2026-09-08T16:30:00.000Z',
  },
  evening: {
    title: 'Evening review',
    dueAt: '2026-09-09T02:00:00.000Z',
    endsAt: '2026-09-09T03:00:00.000Z',
  },
  overnight: {
    title: 'Night deploy',
    dueAt: '2026-09-10T05:00:00.000Z',
    endsAt: '2026-09-10T11:00:00.000Z',
  },
  late: {
    title: 'Late call',
    dueAt: '2026-09-08T05:00:00.000Z',
    endsAt: '2026-09-08T07:00:00.000Z',
  },
  planning: {
    status: 'backlog',
    title: 'Planning',
    dueAt: '2026-09-08T21:00:00.000Z',
    endsAt: '2026-09-08T22:00:00.000Z',
  },
  ...Object.fromEntries(
    [1, 2, 3, 4, 5].map((index) => [
      `busy${index}`,
      {
        title: `Busy ${index}`,
        dueAt: '2026-09-11T17:00:00.000Z',
        endsAt: '2026-09-11T18:00:00.000Z',
      },
    ]),
  ),
};

const tall = { height: 2600, width: 1280 };
const ids: Record<string, string> = {};
let problems: string[];

test.use({ timezoneId: 'America/Los_Angeles' });

async function attach(page: Page, testInfo: TestInfo, name: string, widths?: number[]) {
  const shoot = async (label: string) => {
    const file = testInfo.outputPath(`${label}.png`);

    await page.screenshot({ path: file });
    await testInfo.attach(label, { path: file, contentType: 'image/png' });
  };

  if (!widths) return shoot(name);
  const size = page.viewportSize() ?? { height: 900, width: 1280 };

  for (const width of widths) {
    await page.setViewportSize({ height: size.height, width });
    await shoot(`${name}-${width}`);
  }

  await page.setViewportSize(size);
}

const chip = (page: Page, title: string) =>
  page.locator('.frog-calendar__event', { has: page.getByText(title, { exact: true }) });

async function columnIndex(event: Locator) {
  return event.evaluate((element) => {
    const column = element.closest('.frog-calendar__day-column');

    return [...document.querySelectorAll('.frog-calendar__day-column')].indexOf(column as Element);
  });
}

async function hourOf(page: Page) {
  await page.locator('.frog-calendar__event').first().waitFor();

  return page
    .locator('.frog-calendar__time-grid')
    .evaluate((grid) =>
      parseFloat(getComputedStyle(grid).getPropertyValue('--frog-calendar-hour')),
    );
}

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();

  if (!box) throw new Error('missing calendar box');

  return box;
}

async function task(page: Page, key: string) {
  const response = await page.request.get(`/api/${tasksSlug}/${ids[key]}`);

  return (await response.json()) as { dueAt: string; endsAt: string };
}

test.beforeEach(async ({ page }) => {
  problems = [];

  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(message.text());
  });

  page.on('pageerror', (error) => problems.push(error.message));

  page.on('requestfailed', (request) => {
    if (request.failure()?.errorText !== 'net::ERR_ABORTED') problems.push(request.url());
  });

  page.on('response', (response) => {
    if (response.status() >= 400) problems.push(`${response.status()} ${response.url()}`);
  });

  await page.route('**/favicon.ico', (route) => route.fulfill({ status: 204 }));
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

test('week view places events, overnight events and the now line in Los Angeles time', async ({
  page,
}, testInfo) => {
  await page.goto(calendar('week'));
  const hourHeight = await hourOf(page);

  const evening = chip(page, tasks.evening.title);

  await expect(evening).toBeVisible();
  expect(await columnIndex(evening)).toBe(2);
  await expect(evening).toHaveCSS('top', `${19 * hourHeight}px`);
  await expect(chip(page, tasks.overnight.title)).toHaveCount(2);
  expect(await columnIndex(chip(page, tasks.overnight.title).first())).toBe(3);
  expect(await columnIndex(chip(page, tasks.overnight.title).last())).toBe(4);
  const nowLine = page.locator('.frog-calendar__now:not(.frog-calendar__now--faint)');

  await expect(nowLine).toHaveCount(1);
  expect(
    await nowLine.evaluate((line) =>
      [...document.querySelectorAll('.frog-calendar__day-column')].indexOf(
        line.closest('.frog-calendar__day-column') as Element,
      ),
    ),
  ).toBe(2);

  for (const [name, hour] of [
    ['week-night', 0],
    ['week-evening', 16],
    ['week', 8],
  ] as const) {
    await page.locator('.frog-calendar__time-scroll').evaluate((scroll, top) => {
      scroll.scrollTop = top;
    }, hour * hourHeight);

    await attach(page, testInfo, name, name === 'week' ? [1280, 375] : [1280]);
  }
});

test('week opens a third above now, titled with its range', async ({ page }, testInfo) => {
  await page.goto(calendar('week'));

  const hourHeight = await hourOf(page);
  const scroll = page.locator('.frog-calendar__time-scroll');
  const { clientHeight, scrollTop } = await scroll.evaluate((node) => ({
    clientHeight: node.clientHeight,
    scrollTop: node.scrollTop,
  }));

  expect(Math.abs(scrollTop - (14.5 * hourHeight - clientHeight / 3))).toBeLessThan(2);
  await expect(page.locator('.frog-calendar__header strong')).toHaveText('Sep 6 – 12, 2026');
  await expect(page.getByRole('button', { name: 'Today' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  await expect(page.locator('.frog-calendar__now-label')).toHaveText('2:30p');
  await expect(page.locator('.frog-calendar__day-name[aria-current="date"]')).toHaveText('Tue 8');
  await attach(page, testInfo, 'week-open', [1280, 375]);

  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.locator('.frog-calendar__header strong')).toHaveText('Sep 13 – 19, 2026');
});

test('Next opens each week at its first event, past an overnight tail', async ({ page }) => {
  for (const data of [
    {
      title: 'Week-end deploy',
      dueAt: '2026-09-22T05:00:00.000Z',
      endsAt: '2026-09-22T08:00:00.000Z',
    },
    { title: 'Early sync', dueAt: '2026-09-15T13:00:00.000Z', endsAt: '2026-09-15T13:30:00.000Z' },
  ]) {
    expect((await page.request.post(`/api/${tasksSlug}`, { data })).ok()).toBe(true);
  }

  const scroll = page.locator('.frog-calendar__time-scroll');
  const opensAt = (hours: number, hourHeight: number) =>
    expect
      .poll(async () =>
        Math.abs((await scroll.evaluate((node) => node.scrollTop)) - hours * hourHeight),
      )
      .toBeLessThan(2);

  await page.goto(calendar('week'));
  const hourHeight = await hourOf(page);
  const next = page.getByRole('button', { name: 'Next' });

  await next.click();
  await expect(chip(page, 'Early sync')).toBeVisible();
  await opensAt(5.5, hourHeight);

  await next.click();
  await expect(chip(page, 'Week-end deploy')).toHaveCount(2);
  await opensAt(7.5, hourHeight);
});

test('plain date fields keep their time, and an event ending at midnight stays in its day', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ height: 1500, width: 1280 });
  await page.goto(calendar('week'));
  const hourHeight = await hourOf(page);

  const late = chip(page, tasks.late.title);

  await expect(late).toBeVisible();
  await attach(page, testInfo, 'week-midnight', [1280, 375]);

  await expect(page.locator('.frog-calendar__all-day .frog-calendar__event')).toHaveCount(0);
  await expect(late).toHaveCount(1);
  expect(await columnIndex(late)).toBe(1);
  await expect(late).toHaveCSS('top', `${22 * hourHeight}px`);
  await expect(late).toHaveCSS('height', `${2 * hourHeight}px`);

  await page.goto(calendar('day'));
  await expect(chip(page, tasks.standup.title)).toBeVisible();
  await attach(page, testInfo, 'day-midnight', [1280, 375]);
  await expect(late).toHaveCount(0);
});

test('day view shows the local day', async ({ page }, testInfo) => {
  await page.goto(calendar('day'));
  const hourHeight = await hourOf(page);

  await expect(page.locator('.frog-calendar__header strong')).toHaveText(
    'Tuesday, September 8, 2026',
  );
  await expect(chip(page, tasks.evening.title)).toHaveCSS('top', `${19 * hourHeight}px`);
  await expect(chip(page, tasks.standup.title)).toHaveCSS('top', `${9 * hourHeight}px`);

  await page.locator('.frog-calendar__time-scroll').evaluate((scroll, top) => {
    scroll.scrollTop = top;
  }, 8 * hourHeight);

  await attach(page, testInfo, 'day', [1280, 375]);
});

test('a month drag keeps the time of day', async ({ page }, testInfo) => {
  await page.setViewportSize(tall);
  await page.goto(calendar('month'));

  const planning = chip(page, tasks.planning.title);
  const target = page
    .locator('.frog-calendar__month-cell', {
      has: page.locator('.frog-calendar__month-date', { hasText: /^10$/ }),
    })
    .first();

  const from = await boxOf(planning);
  const to = await boxOf(target);

  await page.mouse.move(from.x + 10, from.y + 5);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 });
  await expect(page.locator('.frog-calendar__month-cell--placing')).toHaveCount(1);
  await attach(page, testInfo, 'month-drag');
  await page.mouse.up();

  await expect
    .poll(() => task(page, 'planning'))
    .toMatchObject({
      dueAt: '2026-09-10T21:00:00.000Z',
      endsAt: '2026-09-10T22:00:00.000Z',
    });

  const toast = page.locator('.payload-toast-item.fb-undo-toast', {
    hasText: 'Moved Planning to Thu, Sep 10',
  });

  await toast.getByRole('button', { name: 'Undo' }).click();

  await expect
    .poll(() => task(page, 'planning'))
    .toMatchObject({ dueAt: tasks.planning.dueAt, endsAt: tasks.planning.endsAt });
  await expect(toast).toHaveCount(0);
  await expect(page.locator('.fb-record-panel #field-title')).toHaveValue(tasks.planning.title);
});

test('a resize previews while dragging and saves the new end', async ({ page }, testInfo) => {
  await page.goto(calendar('week'));
  const hourHeight = await hourOf(page);

  await page.locator('.frog-calendar__time-scroll').evaluate((scroll, top) => {
    scroll.scrollTop = top;
  }, 8 * hourHeight);

  const standup = chip(page, tasks.standup.title);
  const handle = standup.getByLabel('Resize end');
  const box = await boxOf(handle);
  const column = await boxOf(page.locator('.frog-calendar__day-column').nth(2));

  await standup.hover();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, column.y + 11.5 * hourHeight, { steps: 8 });
  await expect(standup).toHaveCSS('height', `${2.5 * hourHeight}px`);
  await attach(page, testInfo, 'resize-preview');
  await page.mouse.up();

  await expect
    .poll(() => task(page, 'standup'))
    .toMatchObject({
      dueAt: tasks.standup.dueAt,
      endsAt: '2026-09-08T18:30:00.000Z',
    });
});

test('"+N more" opens the whole day', async ({ page }, testInfo) => {
  await page.goto(calendar('month'));

  const more = page.getByRole('button', { name: /^\+\d+ more$/ });

  await more.focus();
  await page.keyboard.press('Enter');

  const list = page.getByRole('dialog');

  await expect(list.locator('.frog-calendar__event')).toHaveCount(5);
  await attach(page, testInfo, 'more');
  await page.keyboard.press('Escape');
  await expect(list).toHaveCount(0);
});

test("events take their status option's color", async ({ page }, testInfo) => {
  await page.goto(calendar('day'));
  const hourHeight = await hourOf(page);

  const token = (value: string) =>
    page.locator('.frog-calendar').evaluate((calendar, css) => {
      const probe = document.createElement('div');

      probe.style.color = css;
      calendar.append(probe);
      const color = getComputedStyle(probe).color;

      probe.remove();

      return color;
    }, value);

  await expect(chip(page, tasks.standup.title)).toHaveCSS(
    'border-left-color',
    await token('color-mix(in srgb, var(--color-border-success-strong) 50%, var(--color-bg))'),
  );
  await expect(chip(page, tasks.planning.title)).toHaveCSS(
    'border-left-color',
    await token('var(--color-border-strong)'),
  );

  await page.locator('.frog-calendar__time-scroll').evaluate((scroll, top) => {
    scroll.scrollTop = top;
  }, 8 * hourHeight);

  await attach(page, testInfo, 'day-colors', [1280, 375]);
});

test('the grid corner names the time zone, with its long name on hover', async ({ page }) => {
  await page.goto(calendar('week'));

  const corner = page.locator('.frog-calendar__zone');

  await expect(corner).toHaveText('PDT');
  await expect(corner).toHaveAttribute('title', 'Pacific Daylight Time');

  await page.goto(`/collections/${tasksSlug}/calendar?mode=week&date=2026-11-03T20:00:00.000Z`);
  await expect(corner).toHaveText('PDT → PST');
});

test('refocusing after the zone changes redraws in the new zone with a toast', async ({ page }) => {
  await page.addInitScript(() => {
    const Format = Intl.DateTimeFormat;
    const zoned = (format: Intl.DateTimeFormat) => {
      const resolved = format.resolvedOptions.bind(format);

      format.resolvedOptions = () => {
        const zone = (window as { frogZone?: string }).frogZone;

        return zone ? { ...resolved(), timeZone: zone } : resolved();
      };

      return format;
    };

    Intl.DateTimeFormat = new Proxy(Format, {
      apply: (target, self, args: []) => zoned(Reflect.apply(target, self, args)),
      construct: (target, args: []) => zoned(Reflect.construct(target, args)),
    });
  });

  await page.goto(calendar('week'));

  const corner = page.locator('.frog-calendar__zone');

  await expect(corner).toHaveText('PDT');

  await page.evaluate(() => {
    (window as { frogZone?: string }).frogZone = 'America/New_York';
    window.dispatchEvent(new Event('focus'));
  });

  await expect(corner).toHaveText('EDT');
  await expect(page.getByText('Times now shown in America/New_York')).toBeVisible();
});

test.describe('on a phone', () => {
  test.use({ viewport: { height: 844, width: 390 } });

  test('opens on Day, draws week as 3 days and pages by 3', async ({ page }, testInfo) => {
    await page.goto(`/collections/${tasksSlug}/calendar?date=${now}`);

    const menu = page.getByRole('combobox', { name: 'Mode' });

    await expect(menu).toHaveValue('day');
    await expect(page.locator('.frog-calendar__day-column')).toHaveCount(1);
    await attach(page, testInfo, 'phone-day');

    await menu.selectOption({ label: '3 days' });
    await expect(page.locator('.frog-calendar__day-column')).toHaveCount(3);
    await expect(page.locator('.frog-calendar__header strong')).toHaveText('Sep 8 – 10, 2026');
    await expect(chip(page, tasks.overnight.title).first()).toBeVisible();
    await attach(page, testInfo, 'phone-3-days');

    await page.getByRole('button', { name: 'Next' }).click();
    await expect(page.locator('.frog-calendar__header strong')).toHaveText('Sep 11 – 13, 2026');
    await expect(page.getByRole('button', { name: '4 more' })).toBeVisible();

    const scroll = await page.evaluate(() => ({
      page: document.documentElement.scrollWidth,
      viewport: window.innerWidth,
    }));

    expect(scroll.page).toBeLessThanOrEqual(scroll.viewport);
  });

  test('month shows dots and lists the tapped day', async ({ page }, testInfo) => {
    await page.goto(calendar('month'));

    const eleventh = page.getByRole('button', { name: 'Friday, September 11' });

    await expect(page.locator('.frog-calendar__compact-cell')).toHaveCount(42);
    await expect(eleventh.locator('.frog-calendar__compact-dot')).toHaveCount(3);
    await eleventh.click();

    const list = page.getByRole('region', { name: 'Friday, September 11' });

    await expect(list.locator('.frog-calendar__event')).toHaveCount(5);
    await expect(list).toContainText('5 tasks');
    await attach(page, testInfo, 'phone-month');
  });
});

test.describe('across daylight saving in New York', () => {
  test.use({ timezoneId: 'America/New_York' });

  const march = `/collections/${tasksSlug}/calendar?mode=week&date=2026-03-10T17:00:00.000Z`;

  test('a move across the March change keeps its wall-clock time', async ({ page }) => {
    const response = await page.request.post(`/api/${tasksSlug}`, {
      data: {
        title: 'Early sync',
        dueAt: '2026-03-08T06:00:00.000Z',
        endsAt: '2026-03-08T06:30:00.000Z',
      },
    });

    const id = String(((await response.json()) as { doc: { id: string } }).doc.id);

    await page.goto(march);
    await hourOf(page);

    await page.locator('.frog-calendar__time-scroll').evaluate((scroll) => {
      scroll.scrollTop = 0;
    });

    const from = await boxOf(chip(page, 'Early sync'));
    const monday = await boxOf(page.locator('.frog-calendar__day-column').nth(1));

    const grabY = from.y + 8;

    await page.mouse.move(from.x + 10, grabY);
    await page.mouse.down();
    await page.mouse.move(monday.x + monday.width / 3, grabY, { steps: 12 });
    await page.mouse.up();

    await expect
      .poll(async () => {
        const saved = await page.request.get(`/api/${tasksSlug}/${id}`);

        return (await saved.json()) as { dueAt: string; endsAt: string };
      })
      .toMatchObject({ dueAt: '2026-03-09T05:00:00.000Z', endsAt: '2026-03-09T05:30:00.000Z' });
  });

  test('a click at 2:30 AM on 8 March creates at 3:30 AM, and the corner reads EST → EDT', async ({
    page,
  }) => {
    await page.goto(march);
    await expect(page.locator('.frog-calendar__zone')).toHaveText('EST → EDT');

    const sunday = page.locator('.frog-calendar__day-column').first();
    const hourHeight = await page
      .locator('.frog-calendar__time-grid')
      .evaluate((grid) =>
        parseFloat(getComputedStyle(grid).getPropertyValue('--frog-calendar-hour')),
      );

    await page.locator('.frog-calendar__time-scroll').evaluate((scroll) => {
      scroll.scrollTop = 0;
    });

    const box = await boxOf(sunday);

    await page.mouse.click(box.x + box.width / 3, box.y + 2.5 * hourHeight + 1);
    await page.locator('.fb-record-panel #field-title').fill('Gap call');
    await page.locator('.fb-record-panel-header__save').click();

    await expect
      .poll(async () => {
        const found = await page.request.get(
          `/api/${tasksSlug}?where[title][equals]=Gap%20call&depth=0`,
        );

        return ((await found.json()) as { docs: { dueAt?: string }[] }).docs[0]?.dueAt;
      })
      .toBe('2026-03-08T07:30:00.000Z');
  });
});

test.describe('beside the record panel and at narrow widths', () => {
  test('at 1280 px the record panel floats over the calendar, which keeps its 7 days', async ({
    page,
  }) => {
    await page.setViewportSize({ height: 800, width: 1280 });
    await page.goto(calendar('week'));

    const columns = page.locator('.frog-calendar__day-column');

    await expect(columns.first()).toBeVisible();
    await chip(page, tasks.planning.title).click();
    await expect(page.locator('.fb-record-panel')).toHaveAttribute('data-layout', 'overlay');
    await expect(columns).toHaveCount(7);
  });

  test('at 1000 px a calendar too narrow for a week gives 3 days that fit beside the record panel', async ({
    page,
  }) => {
    await page.setViewportSize({ height: 800, width: 1000 });
    await page.goto(calendar('week'));

    const columns = page.locator('.frog-calendar__day-column');

    await expect(columns.first()).toBeVisible();
    await chip(page, tasks.planning.title).click();
    await expect(page.locator('.fb-record-panel')).toBeVisible();
    await expect(columns).toHaveCount(3);
    await expect(async () => {
      const box = await boxOf(page.locator('.frog-calendar'));
      const last = await boxOf(columns.last());

      expect(last.x + last.width).toBeLessThanOrEqual(box.x + box.width + 1);
    }).toPass();
  });

  test('a calendar 455–490 px wide keeps one gutter width', async ({ page }) => {
    await page.goto(calendar('day'));
    await expect(page.locator('.frog-calendar__time-grid')).toBeVisible();

    const widths = [455, 460, 465, 470, 475, 480, 485, 490];
    const gutters: string[][] = [];

    for (const px of widths) {
      const seen = await page.locator('.frog-calendar').evaluate(
        (element, wide) =>
          new Promise<string[]>((resolve) => {
            Object.assign((element as HTMLElement).style, {
              flex: 'none',
              maxWidth: `${wide}px`,
              width: `${wide}px`,
            });

            const grid = element.querySelector<HTMLElement>('.frog-calendar__time-grid')!;
            const values: string[] = [];
            const tick = () => {
              values.push(grid.style.getPropertyValue('--frog-calendar-gutter'));

              if (values.length < 40) requestAnimationFrame(tick);
              else resolve([...new Set(values.slice(15))]);
            };

            requestAnimationFrame(tick);
          }),
        px,
      );

      gutters.push(seen);
    }

    expect(gutters.map((seen) => seen.length)).toEqual(widths.map(() => 1));
  });

  test('days outside the month are dimmed in the compact month', async ({ page }) => {
    await page.setViewportSize({ height: 844, width: 390 });
    await page.goto(calendar('month'));

    const color = (name: string) =>
      page
        .getByRole('button', { name })
        .locator('.frog-calendar__compact-date')
        .evaluate((element) => getComputedStyle(element).opacity);

    expect(await color('Monday, August 31')).not.toBe(await color('Thursday, September 10'));
  });
});
