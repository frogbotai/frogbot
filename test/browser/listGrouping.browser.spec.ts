import { expect, type Page, test } from '@playwright/test';

import { forgetViewSetup } from './__helpers/viewSetup';
import { prepareView } from './__helpers/viewShots';
import { timezoneId } from './fixtures/crm/shared';

test.use({ timezoneId });

const stages = ['Lead', 'Qualified', 'Proposal', 'Negotiation', 'Won', 'Lost'];

const groups = (page: Page) => page.locator('main.collection-view .fb-list-group');

const group = (page: Page, label: string) =>
  groups(page).filter({ has: page.locator('.fb-list-group__heading', { hasText: label }) });

const count = (page: Page, label: string) => group(page, label).locator('.fb-list-group__count');

const rows = (page: Page, label: string) => group(page, label).locator('tbody > tr');

const setupKey = 'collection-deals-view-list';

const collapseSaved = (page: Page) =>
  page.waitForResponse(
    (response) =>
      response.url().includes(`/payload-preferences/${setupKey}`) &&
      response.request().method() === 'POST',
  );

async function waitForHydration(page: Page) {
  await expect(page.locator('.fb-nav-shell')).toHaveAttribute('data-nav-hydrated', 'true');
}

async function savedSetup(page: Page) {
  const response = await page.request.get(`/api/payload-preferences/${setupKey}`);

  return ((await response.json()) as { value?: Record<string, unknown> }).value ?? {};
}

async function reset(page: Page) {
  await forgetViewSetup(page, 'deals');
  await page.request.delete('/api/payload-preferences/collection-deals');
}

async function total(page: Page, where: string) {
  const response = await page.request.get(`/api/deals?limit=1&depth=0&${where}`);

  return ((await response.json()) as { totalDocs: number }).totalDocs;
}

let errors: string[];
let created: number[];

test.beforeEach(async ({ page }) => {
  errors = [];
  created = [];

  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });

  page.on('pageerror', (error) => errors.push(error.message));

  await prepareView(page);
  await reset(page);
});

test.afterEach(async ({ page }) => {
  for (const id of created) await page.request.delete(`/api/deals/${id}?trash=true`);

  await reset(page);
  expect(errors).toEqual([]);
});

test('opens grouped by the view groupBy, in option order, with true counts', async ({ page }) => {
  await page.goto('/collections/deals');
  await waitForHydration(page);

  await expect(page).toHaveURL(/groupBy=stage/);
  await expect(page.locator('#toggle-group-by')).toContainText('Stage');
  await expect(groups(page).locator('.fb-list-group__heading')).toHaveText(
    stages.map((stage) => new RegExp(`^${stage}`)),
  );

  for (const stage of ['Lead', 'Proposal']) {
    const value = stage.toLowerCase();

    await expect(count(page, stage)).toHaveText(
      String(await total(page, `where[stage][equals]=${value}`)),
    );
  }

  await expect(rows(page, 'Lead').first()).toBeVisible();
});

test('shows empty option groups with 0 under a filter', async ({ page }) => {
  await page.goto('/collections/deals?groupBy=stage&where[name][like]=Inbound');
  await waitForHydration(page);

  await expect(count(page, 'Lead')).toHaveText(
    String(await total(page, 'where[name][like]=Inbound')),
  );
  await expect(count(page, 'Qualified')).toHaveText('0');
  await expect(rows(page, 'Qualified')).toHaveCount(0);
  await expect(groups(page)).toHaveCount(stages.length);
});

test('keeps a collapsed group collapsed after a reload, and reset clears it', async ({ page }) => {
  await page.goto('/collections/deals');
  await waitForHydration(page);
  await expect(rows(page, 'Lead').first()).toBeVisible();

  const saved = collapseSaved(page);
  await group(page, 'Lead').getByRole('button', { name: 'Collapse Lead' }).click();
  await expect(rows(page, 'Lead')).toHaveCount(0);
  await expect(count(page, 'Lead')).not.toHaveText('0');

  await saved;
  await page.reload();
  await waitForHydration(page);

  await expect(group(page, 'Lead').getByRole('button', { name: 'Expand Lead' })).toBeVisible();
  await expect(rows(page, 'Lead')).toHaveCount(0);
  await expect(rows(page, 'Proposal').first()).toBeVisible();

  await group(page, 'Lead').getByRole('button', { name: 'Expand Lead' }).click();
  await expect(rows(page, 'Lead').first()).toBeVisible();

  await group(page, 'Lead').getByRole('button', { name: 'Collapse Lead' }).click();

  await page.locator('.list-controls').getByRole('button', { name: 'More options' }).click();

  await page.getByRole('menuitem', { name: 'Reset to default' }).click();

  await expect(rows(page, 'Lead').first()).toBeVisible();
});

test('a search opens a collapsed group that has a match, and clearing it closes it again', async ({
  page,
}) => {
  const response = await page.request.get(
    '/api/deals?limit=1&depth=0&where[stage][equals]=won&sort=name',
  );

  const [won] = ((await response.json()) as { docs: { name: string }[] }).docs;

  await page.goto('/collections/deals');
  await waitForHydration(page);
  await group(page, 'Won').scrollIntoViewIfNeeded();
  await expect(rows(page, 'Won').first()).toBeVisible();

  const saved = collapseSaved(page);
  await group(page, 'Won').getByRole('button', { name: 'Collapse Won' }).click();
  await saved;
  await expect(rows(page, 'Won')).toHaveCount(0);

  await page.locator('#search-filter-input').fill(won.name);
  await expect(page).toHaveURL(/search=/);
  await expect(group(page, 'Won').getByRole('button', { name: 'Collapse Won' })).toBeVisible();
  await expect(rows(page, 'Won').filter({ hasText: won.name })).toBeVisible();

  await page.locator('#search-filter-input').fill('');
  await expect(page).not.toHaveURL(/search=/);
  await expect(group(page, 'Won').getByRole('button', { name: 'Expand Won' })).toBeVisible();
});

test('collapsing a group after changing the sort keeps the new sort saved', async ({ page }) => {
  await page.goto('/collections/deals?groupBy=stage&sort=name');
  await waitForHydration(page);
  await expect(group(page, 'Lost')).toBeVisible();

  let saved = collapseSaved(page);
  await group(page, 'Lost').getByRole('button', { name: 'Collapse Lost' }).click();
  await saved;

  await page
    .getByRole('button', { name: /sort by name descending/i })
    .first()
    .click();

  await expect(page).toHaveURL(/sort=-name/);
  await expect.poll(async () => (await savedSetup(page)).sort).toBe('-name');

  saved = collapseSaved(page);
  await group(page, 'Won').getByRole('button', { name: 'Collapse Won' }).click();
  await saved;

  expect(await savedSetup(page)).toMatchObject({ sort: '-name' });

  await page.goto('/collections/deals');
  await waitForHydration(page);
  await expect(page).toHaveURL(/sort=-name/);
});

test('deleting the selected rows of one group leaves the other groups alone', async ({ page }) => {
  const ids = new Map<string, number>();

  for (const [name, stage] of [
    ['Grouped delete lost 1', 'lost'],
    ['Grouped delete lost 2', 'lost'],
    ['Grouped delete lost 3', 'lost'],
    ['Grouped delete won 1', 'won'],
    ['Grouped delete won 2', 'won'],
  ]) {
    const response = await page.request.post('/api/deals', { data: { name, stage } });
    const { id } = ((await response.json()) as { doc: { id: number } }).doc;

    ids.set(name, id);
    created.push(id);
  }

  await page.goto('/collections/deals?groupBy=stage&limit=2&where[name][like]=Grouped%20delete');
  await waitForHydration(page);

  const lost = group(page, 'Lost');
  await expect(lost.locator('.fb-list-group__count')).toHaveText('3');
  await expect(rows(page, 'Lost')).toHaveCount(2);

  const selected = await rows(page, 'Lost').locator('td.cell-name').allInnerTexts();

  await lost.locator('thead input[type="checkbox"]').check();
  await expect(lost.locator('#select-all-across-pages')).toHaveCount(0);

  await lost.getByRole('button', { name: /^delete$/i }).click();
  await expect(page.getByText('You are about to move 2 Deals to the trash')).toBeVisible();
  await page.getByRole('button', { name: 'Move to trash' }).click();
  await expect(page.getByText('2 deals moved to the trash')).toBeVisible();

  const read = async (id: number) => {
    const plain = (await page.request.get(`/api/deals/${id}?depth=0`)).status();
    const response = await page.request.get(`/api/deals/${id}?depth=0&trash=true`);
    const { deletedAt } = (await response.json()) as { deletedAt?: string | null };

    return { plain, trashed: Boolean(deletedAt) };
  };

  const state = Object.fromEntries(
    await Promise.all([...ids].map(async ([name, id]) => [name, await read(id)] as const)),
  );

  const expected = Object.fromEntries(
    [...ids.keys()].map((name) => [
      name,
      selected.map((text) => text.trim()).includes(name)
        ? { plain: 404, trashed: true }
        : { plain: 200, trashed: false },
    ]),
  );

  expect(selected).toHaveLength(2);
  expect(state).toEqual(expected);
  expect(state['Grouped delete won 1']).toEqual({ plain: 200, trashed: false });
  expect(state['Grouped delete won 2']).toEqual({ plain: 200, trashed: false });
});

test('loads more rows in one group without moving the others, and keeps them on reload', async ({
  page,
}) => {
  await page.goto('/collections/deals?groupBy=stage&limit=10');
  await waitForHydration(page);

  const lead = group(page, 'Lead');
  const leads = Number(await count(page, 'Lead').innerText());
  const names = (label: string) => rows(page, label).locator('td.cell-name');
  const shown = await names('Lead').allInnerTexts();
  const proposal = await names('Proposal').first().innerText();

  expect(leads).toBeGreaterThan(10);
  await expect(rows(page, 'Lead')).toHaveCount(10);
  await expect(lead.getByRole('button', { name: /next/i })).toHaveCount(0);

  await lead
    .getByRole('button', { name: `Load ${Math.min(10, leads - 10)} more · ${leads - 10} left` })
    .click();

  await expect(page).toHaveURL(/queryByGroup/);
  await expect(rows(page, 'Lead')).toHaveCount(Math.min(20, leads));
  expect((await names('Lead').allInnerTexts()).slice(0, 10)).toEqual(shown);
  await expect(names('Proposal').first()).toHaveText(proposal);

  await page.reload();
  await waitForHydration(page);
  await expect(rows(page, 'Lead')).toHaveCount(Math.min(20, leads));
});

test('loads a later group near the screen without moving the page, and a failure waits for Retry', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });

  let asked = 0;
  let failing = true;

  await page.route(/\/collections\/deals/, (route) => {
    if (!route.request().postData()?.includes('frogbot-render-list-groups')) {
      return route.fallback();
    }

    asked += 1;

    return failing ? route.fulfill({ status: 500 }) : route.fallback();
  });

  await page.goto('/collections/deals?groupBy=stage');
  await waitForHydration(page);

  const height = () =>
    page.evaluate(() => {
      const all = [...document.querySelectorAll('main.collection-view .fb-list-group')];

      return all.at(-1)!.getBoundingClientRect().bottom - all[0].getBoundingClientRect().top;
    });

  const reserved = await height();
  const won = await total(page, 'where[stage][equals]=won');

  await expect(rows(page, 'Lead')).toHaveCount(50);
  await expect(rows(page, 'Won')).toHaveCount(0);
  await expect(count(page, 'Won')).toHaveText(String(won));
  expect(asked).toBe(0);

  await group(page, 'Lost').scrollIntoViewIfNeeded();

  const retry = page.locator('main.collection-view').getByRole('button', { name: 'Retry' });

  await expect(retry).toBeVisible();
  expect(asked).toBe(1);

  failing = false;
  await retry.click();

  await expect(rows(page, 'Won')).toHaveCount(won);
  await expect(retry).toBeHidden();
  expect(asked).toBe(2);
  expect(Math.abs((await height()) - reserved)).toBeLessThan(4);

  errors = errors.filter((message) => !message.includes('500'));
});

test('adds a deal in a group with the stage filled in', async ({ page }) => {
  await page.goto('/collections/deals');
  await waitForHydration(page);

  const before = Number(await count(page, 'Qualified').innerText());
  const qualified = group(page, 'Qualified');

  await qualified.getByRole('button', { name: 'Add to Qualified' }).click();
  await expect(qualified.locator('.fb-list-add__input')).toBeFocused();
  await page.keyboard.type('Grouped add deal');
  await page.keyboard.press('Enter');

  await expect(count(page, 'Qualified')).toHaveText(String(before + 1));
  await expect(qualified.locator('tbody tr', { hasText: 'Grouped add deal' })).toBeVisible();

  const created = await page.request.get(
    '/api/deals?where[name][equals]=Grouped%20add%20deal&depth=0',
  );

  const { docs } = (await created.json()) as { docs: Array<{ id: number; stage: string }> };

  expect(docs.map((doc) => doc.stage)).toEqual(['qualified']);
  await page.request.delete(`/api/deals/${docs[0].id}`);
});

test('a collapsed group\'s "+ Add" opens the create form with the stage filled in', async ({
  page,
}) => {
  await page.goto('/collections/deals');
  await waitForHydration(page);

  const saved = collapseSaved(page);

  await group(page, 'Qualified').getByRole('button', { name: 'Collapse Qualified' }).click();
  await saved;
  await group(page, 'Qualified').getByRole('button', { name: 'Add to Qualified' }).click();

  const drawer = page.locator('.drawer--is-open, dialog[open]').last();

  await expect(drawer.locator('#field-stage')).toContainText('Qualified');
});

test('keeps a person choosing no grouping over the view default', async ({ page }) => {
  await page.goto('/collections/deals?groupBy=');
  await waitForHydration(page);
  await expect(groups(page)).toHaveCount(0);

  await page.goto('/collections/deals');
  await waitForHydration(page);
  await expect(page.locator('main.collection-view table').first()).toBeVisible();
  await expect(groups(page)).toHaveCount(0);
});

test('hides the Group control on the calendar', async ({ page }) => {
  await page.goto('/collections/tasks/calendar');
  await waitForHydration(page);
  await page.locator('main.collection-view .list-controls').waitFor();

  await expect(page.locator('main.collection-view .group-by-control')).toBeHidden();
});
