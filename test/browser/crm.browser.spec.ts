import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, type Page, test } from '@playwright/test';

import { forgetViewSetup } from './__helpers/viewSetup';
import { prepareView, shootView } from './__helpers/viewShots';
import { la, timezoneId, todayDate } from './fixtures/crm/shared';

const shots = path.join(path.dirname(fileURLToPath(import.meta.url)), 'test-results', 'crm-views');

const views = [
  { name: 'companies-list', path: '/collections/companies' },
  { name: 'companies-gallery', path: '/collections/companies/gallery' },
  { name: 'companies-board', path: '/collections/companies/board' },
  { name: 'contacts-list', path: '/collections/contacts' },
  { name: 'deals-list', path: '/collections/deals' },
  { name: 'deals-board', path: '/collections/deals/board' },
  { name: 'activities-list', path: '/collections/activities' },
  { name: 'activities-calendar', path: `/collections/activities/calendar?date=${todayDate}` },
  { name: 'tasks-list', path: '/collections/tasks' },
  { name: 'tasks-board', path: '/collections/tasks/board' },
  { name: 'tasks-calendar', path: `/collections/tasks/calendar?date=${todayDate}` },
  { name: 'media-gallery', path: '/collections/media/gallery' },
];

test.use({ timezoneId });

const createdTasks: number[] = [];
const createdDeals: number[] = [];

test.afterEach(async ({ page }) => {
  for (const id of createdTasks.splice(0)) {
    await page.request.delete(`/api/tasks/${id}?trash=true`);
  }

  for (const id of createdDeals.splice(0)) {
    await page.request.delete(`/api/deals/${id}?trash=true`);
  }
});

function watchErrors(page: Page) {
  const errors: string[] = [];

  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });

  page.on('pageerror', (error) => errors.push(`page: ${error.message}`));

  page.on('requestfailed', (request) => {
    if (request.failure()?.errorText !== 'net::ERR_ABORTED') {
      errors.push(`request: ${request.method()} ${request.url()} ${request.failure()?.errorText}`);
    }
  });

  page.on('response', (response) => {
    if (response.status() >= 400) errors.push(`response: ${response.status()} ${response.url()}`);
  });

  return errors;
}

for (const view of views) {
  test(`shoots the ${view.name} view with no errors`, async ({ page }) => {
    test.setTimeout(60_000);

    const errors = watchErrors(page);

    await prepareView(page);
    await page.goto(view.path);

    const files = await shootView(page, view.name, { path: shots });

    expect(files).toHaveLength(4);

    for (const file of files) expect(existsSync(file)).toBe(true);

    expect(errors).toEqual([]);
  });
}

test('shoots the tasks board and list with the record panel open, with no errors', async ({
  page,
}) => {
  test.setTimeout(120_000);

  const errors = watchErrors(page);

  await prepareView(page);
  const found = await page.request.get(
    `/api/tasks?where[title][equals]=${encodeURIComponent('Prepare the wholesale portal demo')}&limit=1`,
  );

  const [task] = ((await found.json()) as { docs: Array<{ id: number }> }).docs;

  for (const view of [
    { name: 'tasks-board-panel', path: `/collections/tasks/board?record=${task.id}` },
    { name: 'tasks-list-panel', path: `/collections/tasks?record=${task.id}` },
  ]) {
    await page.goto(view.path);

    const files = await shootView(page, view.name, {
      path: shots,
      waitFor: '.fb-record-panel-title__input',
    });

    expect(files).toHaveLength(4);
  }

  expect(errors).toEqual([]);
});

function dayThisYear() {
  const now = new Date();
  const day = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + (now.getUTCMonth() < 6 ? 1 : -1), 15, 12),
  );

  return {
    stored: day.toISOString(),
    text: new Intl.DateTimeFormat('en-US', {
      day: 'numeric',
      month: 'short',
      timeZone: 'UTC',
    }).format(day),
  };
}

async function create<T extends { id: number }>(
  page: Page,
  collection: 'deals' | 'tasks',
  data: Record<string, unknown>,
) {
  const response = await page.request.post(`/api/${collection}`, { data });
  expect(response.ok()).toBe(true);
  const { doc } = (await response.json()) as { doc: T };
  (collection === 'deals' ? createdDeals : createdTasks).push(doc.id);

  return doc;
}

for (const { collection, data, noun } of [
  { collection: 'tasks', data: { title: 'Trash this task' }, noun: 'Task' },
  { collection: 'deals', data: { name: 'Trash this deal' }, noun: 'Deal' },
] as const) {
  test(`Delete moves a ${noun.toLowerCase()} to the trash with no dialog, and Undo brings it back`, async ({
    page,
  }) => {
    const doc = await create(page, collection, data);

    await page.goto(`/collections/${collection}?record=${doc.id}`);

    const panel = page.locator('.fb-record-panel');

    await expect(panel.locator('.fb-record-panel-title__input')).toHaveValue(
      Object.values(data)[0],
    );

    await panel.getByRole('button', { name: 'More options' }).click();
    await page.locator('#action-panel-delete').click();

    await expect(page.locator(`#fb-record-panel-delete-${collection}`)).toHaveCount(0);
    await expect(panel).toHaveCount(0);
    await expect
      .poll(async () => (await page.request.get(`/api/${collection}/${doc.id}`)).status())
      .toBe(404);
    await expect(
      page.getByRole('navigation', { name: 'Collection views' }).getByRole('link', {
        name: 'Trash',
      }),
    ).toBeVisible();

    const toast = page.locator('.payload-toast-item.fb-undo-toast', {
      hasText: `${noun} deleted`,
    });

    await toast.getByRole('button', { name: 'Undo' }).click();

    await expect(panel.locator('.fb-record-panel-title__input')).toHaveValue(
      Object.values(data)[0],
    );
    await expect
      .poll(async () => {
        const response = await page.request.get(`/api/${collection}/${doc.id}?depth=0`);

        return (
          response.ok() && (((await response.json()) as { deletedAt?: null }).deletedAt ?? null)
        );
      })
      .toBeNull();

    await panel.locator('.fb-record-panel-header').getByRole('button', { name: 'Close' }).click();
    await expect(panel).toHaveCount(0);
  });
}

test('each deals board column header shows its stage total, from one aggregate request', async ({
  page,
}) => {
  const prefix = `Pipeline total ${Date.now()}`;
  const amounts = { lead: [1200], proposal: [1000, 2500.5, 340] };

  for (const [stage, values] of Object.entries(amounts)) {
    for (const [index, amount] of values.entries()) {
      await create(page, 'deals', { amount, name: `${prefix} ${stage} ${index}`, stage });
    }
  }

  const filter = `where[name][like]=${encodeURIComponent(prefix)}`;
  const aggregates: string[] = [];

  page.on('request', (request) => {
    if (request.method() === 'POST' && /\/api\/deals\/aggregate/.test(request.url())) {
      aggregates.push(request.url());
    }
  });

  await page.goto(`/collections/deals/board?${filter}`);

  const header = (label: string) =>
    page.locator('.frog-board__column', {
      has: page.locator('.frog-board__column-header', { hasText: label }),
    });

  const total = async (label: string) =>
    Number(
      (await header(label).locator('.frog-board__column-total').innerText()).replace(/[^\d.]/g, ''),
    );

  for (const [stage, label] of [
    ['lead', 'Lead'],
    ['proposal', 'Proposal'],
  ] as const) {
    const response = await page.request.get(
      `/api/deals?${filter}&where[stage][equals]=${stage}&depth=0&pagination=false`,
    );

    const { docs } = (await response.json()) as { docs: Array<{ amount?: number }> };
    const sum = docs.reduce((all, deal) => all + (deal.amount ?? 0), 0);

    expect(docs).toHaveLength(amounts[stage].length);
    await expect(header(label).locator('.frog-board__column-total')).toContainText('$');
    await expect.poll(() => total(label)).toBe(sum);
    await expect(header(label).locator('.frog-board__column-count')).toHaveText(
      String(docs.length),
    );
  }

  expect(aggregates).toHaveLength(1);

  await page.goto('/collections/deals/board');
  await expect(page.locator('.frog-board__column-header').first()).toBeVisible();

  const headers = page.locator('.frog-board__column:not(.frog-board__column--collapsed)');

  for (const column of await headers.all()) {
    await expect(column.locator('.frog-board__column-total')).toContainText('$');
  }
});

test('task and deal dates read short, with no year, in every view', async ({ page }) => {
  const due = dayThisYear();
  const task = await create(page, 'tasks', { dueDate: due.stored, title: 'Short date task' });
  const deal = await create(page, 'deals', {
    closeDate: due.stored,
    name: 'Short date deal',
    stage: 'proposal',
  });

  const taskFilter = `where[title][equals]=${encodeURIComponent('Short date task')}`;

  await page.goto(`/collections/tasks/board?${taskFilter}`);
  await expect(page.locator('.frog-board__card .fb-card__date')).toHaveText(due.text);

  await page.goto(`/collections/tasks?${taskFilter}`);
  await expect(page.locator('td.cell-dueDate')).toHaveText(due.text);

  await page.goto(`/collections/tasks?${taskFilter}&record=${task.id}`);
  await expect(page.locator('.fb-record-panel #field-dueDate')).toHaveText(due.text);

  await page.goto(`/collections/tasks/${task.id}`);
  await expect(page.locator('#field-dueDate input')).toHaveValue(due.text);

  await page.goto(
    `/collections/deals/board?where[name][equals]=${encodeURIComponent('Short date deal')}`,
  );

  await expect(page.locator('.frog-board__card .fb-card__meta')).toContainText(due.text);
  await expect(page.locator('.frog-board__card .fb-card__meta')).not.toContainText(
    String(new Date().getUTCFullYear()),
  );

  await page.goto(`/collections/deals/${deal.id}`);
  await expect(page.locator('#field-closeDate input')).toHaveValue(due.text);
});

test.describe('the calendar', () => {
  const created: number[] = [];

  const createActivity = async (page: Page, data: Record<string, unknown>) => {
    const response = await page.request.post('/api/activities', { data });

    expect(response.ok()).toBe(true);
    const { doc } = (await response.json()) as { doc: { id: number } };

    created.push(doc.id);

    return doc;
  };

  const calendarUrl = (collection: string, mode: string) =>
    `/collections/${collection}/calendar?mode=${mode}&date=${todayDate}`;

  test.beforeEach(async ({ page }) => {
    await forgetViewSetup(page, 'tasks', 'calendar');
    await forgetViewSetup(page, 'activities', 'calendar');
  });

  test.afterEach(async ({ page }) => {
    for (const id of created.splice(0)) await page.request.delete(`/api/activities/${id}`);

    await forgetViewSetup(page, 'tasks', 'calendar');
    await forgetViewSetup(page, 'activities', 'calendar');
  });

  test('a done task keeps its check and title on one line in the all-day row and month', async ({
    page,
  }) => {
    for (const mode of ['week', 'month']) {
      await page.goto(calendarUrl('tasks', mode));

      const titles = page.locator(
        '.frog-calendar__event .fb-record--done .collection-calendar__title',
      );

      await expect(titles.first()).toBeVisible();

      const overflow = await titles.evaluateAll((elements) =>
        elements.map((title) => {
          const chip = title.closest('.frog-calendar__event')!.getBoundingClientRect();

          return Math.round(title.getBoundingClientRect().bottom - chip.bottom);
        }),
      );

      expect(
        overflow.filter((below) => below > 0),
        mode,
      ).toEqual([]);
    }
  });

  test('a short chip keeps its whole time from 60px wide, and drops it below that', async ({
    page,
  }) => {
    const longTitle = 'Renewal terms review with the Kestrel procurement team';

    await createActivity(page, {
      end: la(3, 17, 45),
      start: la(3, 17, 30),
      title: 'Standup',
      type: 'meeting',
    });

    await createActivity(page, {
      end: la(3, 18),
      start: la(3, 17, 45),
      title: 'Quick sync',
      type: 'meeting',
    });

    await createActivity(page, {
      end: la(4, 6, 15),
      start: la(4, 6),
      title: longTitle,
      type: 'meeting',
    });

    const chips = () =>
      page.locator('.frog-calendar__event--compact').evaluateAll((elements) =>
        elements.map((chip) => {
          const box = chip.getBoundingClientRect();
          const right = box.right - parseFloat(getComputedStyle(chip).borderRightWidth);
          const time = chip.querySelector<HTMLElement>('.collection-calendar__time')!;
          const title = chip.querySelector<HTMLElement>(
            '.collection-calendar__line .collection-calendar__title',
          )!;

          const shown = time.getBoundingClientRect();
          const hidden = !shown.width || shown.top >= box.bottom - 1;
          const whole = shown.right <= right + 0.5 && time.scrollWidth === time.clientWidth;

          return {
            name: chip.querySelector('[data-record-title]')!.getAttribute('data-record-title')!,
            time: hidden ? 'hidden' : whole ? 'whole' : 'cut',
            titleShown: title.clientWidth,
            titleTruncated: title.scrollWidth > title.clientWidth,
            width: Math.round(box.width),
          };
        }),
      );

    const chip = async (name: string) => (await chips()).find((found) => found.name === name)!;

    await page.setViewportSize({ width: 1280, height: 1000 });
    await page.goto(calendarUrl('activities', 'week'));

    await expect(
      page.locator('.frog-calendar__event--compact [data-record-title="Standup"]'),
    ).toBeVisible();

    const folded = await chip('Standup');

    expect(folded.width).toBeLessThan(60);
    expect(folded).toMatchObject({ time: 'hidden' });
    expect(folded.titleShown).toBeGreaterThan(0);
    expect((await chips()).filter((found) => found.time === 'cut')).toEqual([]);

    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.goto(calendarUrl('activities', 'week'));

    await expect(
      page.locator('.frog-calendar__event--compact [data-record-title="Standup"]'),
    ).toBeVisible();

    const side = await chip('Standup');

    expect(side.width).toBeGreaterThanOrEqual(60);
    expect(side.time).toBe('whole');
    expect(await chip(longTitle)).toMatchObject({ time: 'whole', titleTruncated: true });
    expect((await chips()).filter((found) => found.time === 'cut')).toEqual([]);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/collections/activities/calendar?mode=week&date=${la(3, 12).slice(0, 10)}`);
    await expect(page.locator('.frog-calendar__event--compact').first()).toBeVisible();

    const phone = await chips();

    expect(phone.filter((found) => found.time === 'cut')).toEqual([]);
    expect(phone.filter((found) => found.width >= 60 && found.time !== 'whole')).toEqual([]);
    expect(phone.filter((found) => found.width < 60 && found.time !== 'hidden')).toEqual([]);
  });

  test('a chip shows a whole row of field values or none, never a half row', async ({ page }) => {
    for (const width of [1600, 1280]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.goto(calendarUrl('activities', 'week'));

      const rows = page.locator('.frog-calendar__event .collection-calendar__fields');

      await expect(rows.first()).toBeVisible();

      const cut = await rows.evaluateAll((elements) =>
        elements.flatMap((row) => {
          const chip = row.closest<HTMLElement>('.frog-calendar__event')!;
          const bottom =
            chip.getBoundingClientRect().bottom -
            parseFloat(getComputedStyle(chip).borderBottomWidth);

          const below = Math.round(row.getBoundingClientRect().bottom - bottom);

          return below > 0
            ? [
                `${chip.querySelector('[data-record-title]')?.getAttribute('data-record-title')}: ${below}px`,
              ]
            : [];
        }),
      );

      expect(cut, `${width}px`).toEqual([]);
    }
  });

  test('a chip dragged out of the week "+N" list starts where it is dropped, like a grid chip', async ({
    page,
  }) => {
    const ids = new Map<string, number>();

    for (const name of ['A', 'B', 'C', 'D', 'E']) {
      const doc = await createActivity(page, {
        end: la(5, 10),
        start: la(5, 9),
        title: `Pop ${name}`,
        type: 'meeting',
      });

      ids.set(`Pop ${name}`, doc.id);
    }

    const readStart = async (title: string) =>
      (
        (await (await page.request.get(`/api/activities/${ids.get(title)}?depth=0`)).json()) as {
          start: string;
        }
      ).start;

    const dragToTuesdayAt3 = async (fromGrid: boolean, open: () => Promise<unknown>, skip = '') => {
      await page.goto(calendarUrl('activities', 'week'));

      const tuesday = page.locator('.frog-calendar__day-column').nth(2);

      await page.locator('.frog-calendar__time-scroll').evaluate((scroll, top) => {
        scroll.scrollTop = top;
      }, 8 * 48);

      await open();

      const chips = page.locator('[data-record-title^="Pop "]');

      await expect(chips.first()).toBeVisible();

      const picked = await chips.evaluateAll(
        (elements, { grid, skip }) =>
          elements
            .map((element, index) => ({
              index,
              inGrid: Boolean(element.closest('.frog-calendar__day-column')),
              title: element.getAttribute('data-record-title')!,
            }))
            .find((chip) => chip.inGrid === grid && chip.title !== skip)!,
        { grid: fromGrid, skip },
      );

      const chip = (await chips.nth(picked.index).boundingBox())!;
      const column = (await tuesday.boundingBox())!;
      const hour = column.height / 24;
      const x = chip.x + chip.width / 2;
      const y = chip.y + Math.min(6, chip.height / 2);

      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + 6, y + 6, { steps: 3 });
      await page.mouse.move(column.x + column.width / 2, column.y + 15 * hour + 4, { steps: 15 });
      await page.mouse.up();

      return picked.title;
    };

    const fromList = await dragToTuesdayAt3(false, () =>
      page.locator('.frog-calendar__more-chip').first().click(),
    );

    await expect.poll(() => readStart(fromList)).toBe(la(1, 15));

    const fromGrid = await dragToTuesdayAt3(true, async () => {}, fromList);

    await expect.poll(() => readStart(fromGrid)).toBe(la(1, 15));
  });

  test('the month "+N more" list shows no time on a multi-day item', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(calendarUrl('activities', 'month'));
    await page.locator('.frog-calendar__more').first().click();

    const list = page.locator('.frog-calendar__more-list');
    const campaign = list.locator('[data-record-title="Summer outreach campaign"]');

    await expect(campaign).toBeVisible();
    await expect(campaign.locator('.collection-calendar__time')).toHaveCount(0);
    await expect(list.locator('.collection-calendar__time').first()).toBeVisible();
  });

  test('the phone all-day label fits its gutter on one line, no smaller than before', async ({
    page,
  }) => {
    const label = page.locator('.frog-calendar__all-day-label > span');

    const measure = () =>
      label.evaluate((span) => {
        const gutter = span.parentElement!.getBoundingClientRect();
        const row = span.closest('.frog-calendar__all-day')!.getBoundingClientRect();
        const text = document.createRange();

        text.selectNodeContents(span);
        const box = text.getBoundingClientRect();

        return {
          below: Math.round(box.bottom - row.bottom),
          fontSize: parseFloat(getComputedStyle(span).fontSize),
          inside: box.left >= gutter.left && box.right <= gutter.right,
          lines: new Set([...text.getClientRects()].map((line) => Math.round(line.top))).size,
          transform: getComputedStyle(span).textTransform,
        };
      });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(calendarUrl('activities', 'day'));
    await expect(label).toBeVisible();

    const phone = await measure();

    expect(phone).toMatchObject({ inside: true, lines: 1, transform: 'none' });
    expect(phone.below).toBeLessThanOrEqual(0);
    expect(phone.fontSize).toBeGreaterThanOrEqual(11);

    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.goto(calendarUrl('activities', 'day'));
    await expect(label).toBeVisible();
    expect(await measure()).toMatchObject({ fontSize: 11, lines: 1, transform: 'uppercase' });
  });

  test('an Unscheduled row shows the first card field beside its title', async ({ page }) => {
    const { docs } = (await (
      await page.request.get(
        `/api/tasks?where[title][equals]=${encodeURIComponent('Minimal task')}&depth=0`,
      )
    ).json()) as { docs: Array<{ status: string }> };

    expect(docs[0].status).toBeTruthy();

    await page.goto(calendarUrl('tasks', 'week'));
    await page.getByRole('button', { name: /Unscheduled/ }).click();

    const row = page.locator('.frog-tray__row', { hasText: 'Minimal task' });

    await expect(row.locator('.frog-tray__aside .fb-option-pill')).toBeVisible();
  });
});

async function resetBoardPreferences(page: Page, slug: string) {
  for (const key of [
    `frogbot:collection-view:${slug}`,
    `collection-${slug}`,
    `collection-${slug}-view-board`,
  ]) {
    await page.request.delete(`/api/payload-preferences/${key}`);
  }
}

test('folds card facts into "+N" once relationship names arrive, instead of cutting them', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await resetBoardPreferences(page, 'deals');
  await page.goto('/collections/deals/board');
  await page.locator('.fb-card__meta').first().waitFor();

  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const rows = [...document.querySelectorAll<HTMLElement>('.fb-card__meta')];
          const folded = (row: HTMLElement) => row.querySelector('.fb-card__meta-more') !== null;

          return {
            cut: rows.filter((row) => row.scrollWidth > row.clientWidth + 1 && !folded(row)).length,
            folded: rows.some(folded),
            loading: rows.some((row) => /Loading/.test(row.textContent ?? '')),
          };
        }),
      { timeout: 10_000 },
    )
    .toEqual({ cut: 0, folded: true, loading: false });

  await resetBoardPreferences(page, 'deals');
});

test('keeps the phone column chip strip 32 px tall with its chips whole on tall boards', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });

  for (const slug of ['deals', 'tasks']) {
    await resetBoardPreferences(page, slug);
    await page.goto(`/collections/${slug}/board`);
    await page.locator('.frog-board-chips__chip').first().waitFor();
    await page.locator('.fb-card__title').first().waitFor();

    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const strip = document.querySelector('.frog-board-chips')!.getBoundingClientRect();
            const chip = document.querySelector('.frog-board-chips__chip')!.getBoundingClientRect();

            return {
              chipCut: chip.bottom > strip.bottom + 0.5 || chip.top < strip.top - 0.5,
              strip: Math.round(strip.height),
            };
          }),
        { message: slug },
      )
      .toEqual({ chipCut: false, strip: 32 });

    await resetBoardPreferences(page, slug);
  }
});

test('keeps the phone Undo button 32 px tall with a 44 px tap area inside its toast', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await resetBoardPreferences(page, 'tasks');

  const found = await page.request.get(
    `/api/tasks?where[title][equals]=${encodeURIComponent('Follow up #5')}&limit=1&depth=0`,
  );

  const [task] = ((await found.json()) as { docs: Array<{ id: number }> }).docs;

  await page.request.patch(`/api/tasks/${task.id}`, { data: { completed: false } });

  await page.goto(`/collections/tasks/board?record=${task.id}`);
  await page.locator('.fb-record-panel-header__complete', { hasText: 'Mark complete' }).click();

  const toast = page.locator('.payload-toast-item.fb-undo-toast', { hasText: 'completed' });
  const undo = toast.getByRole('button', { name: 'Undo' });

  await expect(undo).toBeVisible();

  const { box, button } = await toast.evaluate(async (element) => {
    await Promise.all(element.getAnimations({ subtree: true }).map(({ finished }) => finished));

    const rect = (node: Element) => {
      const { height, width, x, y } = node.getBoundingClientRect();

      return { height, width, x, y };
    };

    return { box: rect(element), button: rect(element.querySelector('.fb-undo-toast__action')!) };
  });

  const hits = await page.evaluate(
    ({ x, above, below }) =>
      [above, below].map(
        (y) => document.elementFromPoint(x, y)?.closest('.fb-undo-toast__action') !== null,
      ),
    {
      above: button.y - 5,
      below: button.y + button.height + 5,
      x: button.x + button.width / 2,
    },
  );

  expect(Math.round(button.height)).toBe(32);
  expect(Math.round(box.height)).toBeLessThanOrEqual(48);
  expect(button.y - 6).toBeGreaterThanOrEqual(box.y - 0.5);
  expect(button.y + button.height + 6).toBeLessThanOrEqual(box.y + box.height + 0.5);
  expect(hits).toEqual([true, true]);

  await page.mouse.click(button.x + button.width / 2, button.y - 5);

  await expect
    .poll(async () => {
      const response = await page.request.get(`/api/tasks/${task.id}?depth=0`);

      return ((await response.json()) as { completed?: boolean }).completed;
    })
    .toBe(false);

  await page.request.patch(`/api/tasks/${task.id}`, { data: { completed: false } });
  await resetBoardPreferences(page, 'tasks');
});
