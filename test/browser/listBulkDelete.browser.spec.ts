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
    if (message.type() === 'error' && !message.text().includes('status of 403')) {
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
  for (const name of names) {
    const response = await page.request.post('/api/deals', { data: { name, stage: 'lead' } });

    created.push(((await response.json()) as { doc: { id: number } }).doc.id);
  }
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

  await page.getByRole('button', { name: /^confirm$/i }).click();
  await refused;

  const toasts = page.locator('[data-sonner-toast]');
  await expect(toasts.filter({ hasText: forbidden.detail })).toHaveCount(1);
  await expect(toasts).toHaveCount(1);
  await expect(page.getByText(/moved to trash/i)).toHaveCount(0);
  await expect(page.getByText(/unknown error/i)).toHaveCount(0);

  await expect(rows.nth(0).locator('input[type="checkbox"]')).toBeChecked();
  await expect(rows.nth(1).locator('input[type="checkbox"]')).toBeChecked();
  await expect(page.locator('.list-selection__count').first()).toContainText('2');

  for (const id of created) {
    expect((await page.request.get(`/api/deals/${id}?depth=0`)).status()).toBe(200);
  }
});
