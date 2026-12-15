import { expect, type Page, test } from '@playwright/test';

import { forgetViewSetup } from './__helpers/viewSetup';
import { prepareView } from './__helpers/viewShots';
import { timezoneId } from './fixtures/crm/shared';

test.use({ timezoneId });

const forbidden = {
  type: 'https://docs.frogbot.ai/errors#auth.forbidden',
  code: 'auth.forbidden',
  title: 'Forbidden',
  status: 403,
  detail: 'You are not allowed to perform this action.',
  hint: 'Ask an admin for access.',
  docs: 'https://docs.frogbot.ai/access-control/overview',
  retryable: false,
  errors: [{ message: 'You are not allowed to perform this action.' }],
};

let errors: string[];
let created: number[];

test.beforeEach(async ({ page }) => {
  errors = [];
  created = [];

  page.on('console', (message) => {
    if (message.type() === 'error' && !/status of 40[03]/.test(message.text())) {
      errors.push(message.text());
    }
  });

  page.on('pageerror', (error) => errors.push(error.message));

  await prepareView(page);
  await forgetViewSetup(page, 'deals');
});

test.afterEach(async ({ page }) => {
  for (const id of created) await page.request.delete(`/api/deals/${id}?trash=true`);

  await forgetViewSetup(page, 'deals');
  expect(errors).toEqual([]);
});

async function createDeals(page: Page, names: string[]) {
  const ids = new Map<string, number>();

  for (const name of names) {
    const response = await page.request.post('/api/deals', { data: { name, stage: 'lead' } });
    const { id } = ((await response.json()) as { doc: { id: number } }).doc;

    created.push(id);
    ids.set(name, id);
  }

  return ids;
}

const toasts = (page: Page) => page.locator('[data-sonner-toast]');
const row = (page: Page, name: string) =>
  page.locator('main.collection-view tbody > tr').filter({ hasText: name });

const box = (page: Page, name: string) => row(page, name).locator('input[type="checkbox"]');

async function open(page: Page, url: string, rowCount: number) {
  await page.goto(url);
  await expect(page.locator('.fb-nav-shell')).toHaveAttribute('data-nav-hydrated', 'true');
  await expect(page.locator('main.collection-view tbody > tr')).toHaveCount(rowCount);
}

async function deleteSelected(page: Page, status: number) {
  await page
    .getByRole('button', { name: /^delete$/i })
    .first()
    .click();

  const answered = page.waitForResponse(
    (response) => response.request().method() === 'PATCH' && response.status() === status,
  );

  await page.getByRole('button', { name: 'Move to trash', exact: true }).click();
  await answered;
}

async function answerPartially(page: Page, trashed: number, locked: number) {
  await page.route(
    (url) => url.pathname === '/api/deals',
    async (route) => {
      if (route.request().method() !== 'PATCH') return route.fallback();

      await page.request.patch(`/api/deals/${trashed}`, {
        data: { deletedAt: new Date().toISOString() },
      });

      await route.fulfill({
        status: 400,
        json: {
          docs: [{ id: trashed }],
          errors: [{ id: locked, message: 'This Deal is locked by another user.' }],
          message: 'Unable to update 1 out of 2 Deals',
        },
      });
    },
  );
}

test('a refused bulk delete reports the reason once and keeps the rows selected', async ({
  page,
}) => {
  await createDeals(page, ['Refused delete 1', 'Refused delete 2', 'Refused delete 3']);

  await page.route(
    (url) => url.pathname === '/api/deals',
    (route) =>
      route.request().method() === 'PATCH'
        ? route.fulfill({ status: 403, json: forbidden })
        : route.fallback(),
  );

  await page.goto('/collections/deals?where[name][like]=Refused%20delete');
  await expect(page.locator('.fb-nav-shell')).toHaveAttribute('data-nav-hydrated', 'true');

  const rows = page.locator('main.collection-view tbody > tr');
  await expect(rows).toHaveCount(3);

  await rows.nth(0).locator('input[type="checkbox"]').check();
  await rows.nth(1).locator('input[type="checkbox"]').check();
  await expect(page.locator('.list-selection__count').first()).toContainText('2');

  await page
    .getByRole('button', { name: /^delete$/i })
    .first()
    .click();

  await expect(page.getByText('You are about to move 2 Deals to the trash')).toBeVisible();

  const refused = page.waitForResponse(
    (response) => response.request().method() === 'PATCH' && response.status() === 403,
  );

  await page.getByRole('button', { name: 'Move to trash', exact: true }).click();
  await refused;

  const toasts = page.locator('[data-sonner-toast]');
  await expect(toasts.filter({ hasText: forbidden.detail })).toHaveCount(1);
  await expect(toasts).toHaveCount(1);
  await expect(page.getByText(/moved to (the )?trash/i)).toHaveCount(0);
  await expect(page.getByText(/unknown error/i)).toHaveCount(0);

  await expect(rows.nth(0).locator('input[type="checkbox"]')).toBeChecked();
  await expect(rows.nth(1).locator('input[type="checkbox"]')).toBeChecked();
  await expect(page.locator('.list-selection__count').first()).toContainText('2');

  for (const id of created) {
    expect((await page.request.get(`/api/deals/${id}?depth=0`)).status()).toBe(200);
  }
});

test('a partial delete counts only the trashed record and keeps the failed row selected', async ({
  page,
}) => {
  const ids = await createDeals(page, ['Partial A', 'Partial B', 'Partial C']);

  await answerPartially(page, ids.get('Partial A')!, ids.get('Partial B')!);
  await open(page, '/collections/deals?groupBy=&limit=10&where[name][like]=Partial', 3);

  await box(page, 'Partial A').check();
  await box(page, 'Partial B').check();
  await deleteSelected(page, 400);

  await expect(toasts(page).filter({ hasText: '1 deal moved to the trash' })).toHaveCount(1);
  await expect(row(page, 'Partial A')).toHaveCount(0);
  await expect(box(page, 'Partial B')).toBeChecked();
  await expect(box(page, 'Partial C')).not.toBeChecked();
});

test('a partial delete on page 2 stays on page 2 with the failed row selected', async ({
  page,
}) => {
  const ids = await createDeals(page, ['Paged A', 'Paged B', 'Paged C', 'Paged D']);

  await answerPartially(page, ids.get('Paged C')!, ids.get('Paged D')!);

  await open(
    page,
    '/collections/deals?groupBy=&sort=name&limit=2&page=2&where[name][like]=Paged',
    2,
  );

  await box(page, 'Paged C').check();
  await box(page, 'Paged D').check();
  await deleteSelected(page, 400);

  await expect(row(page, 'Paged C')).toHaveCount(0);
  await expect(box(page, 'Paged D')).toBeChecked();
  expect(new URL(page.url()).searchParams.get('page')).toBe('2');
});

test('a success that changed no records still clears the selection', async ({ page }) => {
  await createDeals(page, ['Gone A', 'Gone B', 'Gone C']);

  await page.route(
    (url) => url.pathname === '/api/deals',
    (route) =>
      route.request().method() === 'PATCH'
        ? route.fulfill({
            status: 200,
            json: { docs: [], errors: [], message: 'Updated successfully.' },
          })
        : route.fallback(),
  );

  await open(page, '/collections/deals?groupBy=&limit=10&where[name][like]=Gone', 3);

  await box(page, 'Gone A').check();
  await box(page, 'Gone B').check();
  await deleteSelected(page, 200);

  await expect(box(page, 'Gone A')).not.toBeChecked();
  await expect(box(page, 'Gone B')).not.toBeChecked();
});
