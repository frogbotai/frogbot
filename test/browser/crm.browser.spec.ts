import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, type Page, test } from '@playwright/test';

import { prepareView, shootView } from './__helpers/viewShots';
import { timezoneId, todayDate } from './fixtures/crm/shared';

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
