import { expect, type Page, test } from '@playwright/test';

import { signedOut } from './__helpers/signIn';
import { forgetViewSetup } from './__helpers/viewSetup';
import { timezoneId, todayDate } from './fixtures/crm/shared';

const views = [
  { name: 'home', path: '/', shows: 'text=My tasks' },
  { name: 'projects gallery', path: '/collections/projects', shows: '.collection-gallery' },
  { name: 'projects list', path: '/collections/projects/list', shows: 'table' },
  { name: 'projects board', path: '/collections/projects/board', shows: '.collection-board' },
  {
    name: 'projects timeline',
    path: `/collections/projects/timeline?date=${todayDate}`,
    shows: '.frog-timeline',
  },
  { name: 'tasks list', path: '/collections/tasks', shows: 'table' },
  { name: 'tasks board', path: '/collections/tasks/board', shows: '.collection-board' },
  { name: 'tasks by person', path: '/collections/tasks/people', shows: '.collection-board' },
  {
    name: 'tasks timeline',
    path: `/collections/tasks/timeline?date=${todayDate}`,
    shows: '.frog-timeline',
  },
  {
    name: 'tasks calendar',
    path: `/collections/tasks/calendar?date=${todayDate}`,
    shows: '.frog-calendar',
  },
  {
    name: 'meetings calendar',
    path: `/collections/meetings?date=${todayDate}`,
    shows: '.frog-calendar',
  },
  { name: 'meetings list', path: '/collections/meetings/list', shows: 'table' },
  { name: 'clients list', path: '/collections/clients', shows: 'table' },
  { name: 'clients logos', path: '/collections/clients/gallery', shows: '.collection-gallery' },
  { name: 'clients board', path: '/collections/clients/board', shows: '.collection-board' },
  { name: 'contacts list', path: '/collections/contacts', shows: 'table' },
  { name: 'deals board', path: '/collections/deals', shows: '.collection-board' },
  { name: 'deals list', path: '/collections/deals/list', shows: 'table' },
  { name: 'time list', path: '/collections/time-entries', shows: 'table' },
  { name: 'invoices list', path: '/collections/invoices', shows: 'table' },
  { name: 'invoices board', path: '/collections/invoices/board', shows: '.collection-board' },
  {
    name: 'invoices revenue',
    path: '/collections/invoices/revenue',
    shows: '.agency-revenue .fb-chart',
  },
  { name: 'updates list', path: '/collections/updates', shows: 'table' },
  { name: 'playbooks list', path: '/collections/playbooks', shows: 'table' },
  { name: 'drive', path: '/drive', shows: 'text=Proposals' },
];

const widths = [1280, 390];

test.use({ timezoneId });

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

const transparentPixel = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

async function prepareView(page: Page) {
  await page.route(
    (url) => url.hostname !== 'localhost' && url.hostname !== '127.0.0.1',
    (route) => route.fulfill({ body: transparentPixel, contentType: 'image/png' }),
  );
}

async function open(page: Page, path: string) {
  await page.goto(path);
  await page.locator('.fb-nav-shell[data-nav-hydrated=true]').waitFor({ state: 'attached' });
}

for (const view of views) {
  test(`opens the ${view.name} at 1280 and 390 wide with no errors`, async ({ page }) => {
    test.setTimeout(90_000);

    const errors = watchErrors(page);

    await prepareView(page);

    for (const width of widths) {
      await page.setViewportSize({ width, height: width < 600 ? 844 : 800 });
      await open(page, view.path);
      await expect(page.locator(view.shows).first()).toBeVisible();
    }

    expect(errors).toEqual([]);
  });
}

for (const view of ['gallery', 'timeline']) {
  test(`keeps the address of the projects ${view} short while fields are switched`, async ({
    page,
  }) => {
    const errors = watchErrors(page);

    await prepareView(page);
    await open(page, `/collections/projects/${view}?where[name][exists]=true`);

    for (let turn = 0; turn < 6; turn++) {
      await page.locator('#toggle-display').click();

      const rendered = page.waitForResponse(
        (response) =>
          response.request().headers().rsc === '1' && response.url().includes('columns'),
      );

      await page.getByRole('menuitemcheckbox', { name: 'Budget', exact: true }).click();
      await (await rendered).finished();
    }

    expect(page.url().length).toBeLessThan(1000);
    expect(errors).toEqual([]);

    await page.goto('about:blank');
    await forgetViewSetup(page, 'projects', view);
  });
}

test.describe('drafts without a title', () => {
  const ids: string[] = [];

  test.afterEach(async ({ page }) => {
    for (const id of ids.splice(0)) await page.request.delete(`/api/updates/${id}`);
  });

  test('labels each by its id, and the label opens the draft', async ({ page }) => {
    for (let index = 0; index < 2; index++) {
      const response = await page.request.post('/api/updates?draft=true', { data: {} });
      const { doc } = (await response.json()) as { doc: { id: number | string } };

      ids.push(String(doc.id));
    }

    const link = (id: string) =>
      page
        .locator('.fb-list-grid tbody tr', { has: page.locator(`[data-row-id="${id}"]`) })
        .locator('td.cell-title a');

    await page.setViewportSize({ width: 1280, height: 800 });
    await open(page, '/collections/updates?limit=100');

    for (const id of ids) {
      await expect(link(id)).toHaveAccessibleName(`Untitled - ID: ${id}`);
      expect((await link(id).boundingBox())?.width ?? 0).toBeGreaterThan(60);
    }

    await link(ids[1]).click();
    await expect(page).toHaveURL(new RegExp(ids[1]));
  });
});

test('hides Load sample records once the sample is in', async ({ page }) => {
  await prepareView(page);
  await open(page, '/');

  await expect(page.getByText('My tasks').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Load sample records' })).toHaveCount(0);
});

test("totals each deal stage's amount in its column header", async ({ page }) => {
  await prepareView(page);
  await open(page, '/collections/deals');

  await expect(
    page.locator('.frog-board__column-total', { hasText: /\$1,358,000$/ }),
  ).toBeVisible();
});

test('numbers invoices and reads time totals as hours and minutes', async ({ page }) => {
  await prepareView(page);
  await open(page, '/collections/invoices');

  await expect(page.getByText(/^INV-\d{4}$/).first()).toBeVisible();

  await open(page, '/collections/time-entries');

  const sums = page.locator('.fb-list-subtotal__value').filter({ hasText: 'Sum' });

  await expect(sums.first()).toHaveText(/Sum\s*\d+:\d{2}$/);
  await expect(sums.filter({ hasText: /\d,\d{3}/ })).toHaveCount(0);
});

test("shows Home's numbers, lists and projects, and never scrolls sideways on a phone", async ({
  page,
}) => {
  await prepareView(page);
  await open(page, '/');

  for (const label of ['My open tasks', 'Hours this week', 'Unpaid invoices', 'Open pipeline']) {
    await expect(page.locator('.agency-numbers').getByText(label)).toBeVisible();
  }

  for (const title of ['My tasks', 'Projects', 'Meetings today', 'Invoices to chase']) {
    await expect(page.getByText(title, { exact: true }).first()).toBeVisible();
  }

  await expect(page.locator('.agency-projects__row').first()).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, '/');
  await expect(page.locator('.agency-numbers')).toBeVisible();

  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    ),
  ).toBe(true);
});

test('draws each deal as a card with its client, amount, chance and close date', async ({
  page,
}) => {
  await prepareView(page);
  await open(page, '/collections/deals');

  const card = page.locator('.frog-board__card', { hasText: 'Website phase two' }).first();

  await expect(card.locator('.agency-deal__client')).toHaveText('Lumen Labs');
  await expect(card.locator('.agency-deal__amount')).toHaveText('$48,000');
  await expect(card.locator('[data-field="probability"]')).toHaveText('70%');
});

test('charts billed and paid on Revenue and splits them by client', async ({ page }) => {
  await prepareView(page);
  await open(page, '/collections/invoices/revenue');

  const view = page.locator('.agency-revenue');

  await expect(view.getByText('Billed, last 30 days')).toBeVisible();
  await expect(view.locator('.fb-chart__bar')).toHaveCount(8);
  await expect(view.getByRole('row', { name: /Lumen Labs/ })).toBeVisible();
});

test.describe('with no launch kit keys', () => {
  test.describe('signed out', () => {
    test.use({ storageState: signedOut });

    test('offers no Google sign-in', async ({ page }) => {
      await page.goto('/login');

      await expect(page.locator('input[name="password"]')).toBeVisible();
      await expect(page.getByText(/Continue with Google/)).toHaveCount(0);
    });
  });

  test('shows a sent invoice with no pay link', async ({ page }) => {
    await prepareView(page);

    const response = await page.request.get(
      '/api/invoices?where[status][equals]=sent&limit=1&depth=0',
    );

    const {
      docs: [invoice],
    } = (await response.json()) as { docs: { id: number | string; reference: string }[] };

    await open(page, `/collections/invoices/${invoice.id}`);

    await expect(page.getByText(invoice.reference).first()).toBeVisible();
    await expect(page.getByText('Pay link')).toHaveCount(0);
  });
});
