import { expect, type Page, test } from '@playwright/test';

const created: Array<{ collection: string; id: number }> = [];

async function create(
  page: Page,
  collection: string,
  title: string,
  data: Record<string, unknown> = {},
) {
  const response = await page.request.post(`/api/${collection}`, { data: { title, ...data } });
  expect(response.ok()).toBe(true);
  const { doc } = (await response.json()) as { doc: { id: number } };
  created.push({ collection, id: doc.id });

  return doc.id;
}

async function read(page: Page, collection: string, id: number, draft = false) {
  const response = await page.request.get(`/api/${collection}/${id}${draft ? '?draft=true' : ''}`);

  return (await response.json()) as Record<string, unknown>;
}

const panel = (page: Page) => page.locator('.fb-record-panel');
const header = (page: Page) => page.locator('.fb-record-panel-header');
const title = (page: Page) => page.locator('.fb-record-panel-title__input');
const offlineBanner = (page: Page) =>
  panel(page).getByText("You're offline. Changes can't be saved.");

const recordParam = (page: Page) => new URL(page.url()).searchParams.get('record');

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
});

test.afterEach(async ({ page, context }) => {
  await context.setOffline(false);

  for (const { collection, id } of created.splice(0)) {
    await page.request.delete(`/api/${collection}/${id}`);
  }
});

test('j and k move on from a missing record', async ({ page }) => {
  const first = await create(page, 'journal', 'Stale neighbour A');
  const last = await create(page, 'journal', 'Stale neighbour B');

  await page.goto('/collections/journal?record=999999');
  await expect(panel(page).getByText(/was deleted or you don't have access/)).toBeVisible();

  await page.keyboard.press('j');
  await expect.poll(() => recordParam(page)).not.toBe('999999');
  expect([String(first), String(last)]).toContain(recordParam(page));

  await page.goto('/collections/journal?record=999999');
  await expect(panel(page).getByText(/was deleted or you don't have access/)).toBeVisible();

  await page.keyboard.press('k');
  await expect.poll(() => recordParam(page)).not.toBe('999999');
  expect([String(first), String(last)]).toContain(recordParam(page));
});

test('Undo of Mark complete on a drafts collection keeps draft edits out of the live record', async ({
  page,
}) => {
  const id = await create(page, 'briefs', 'Live brief', { _status: 'published' });

  await page.goto(`/collections/briefs?record=${id}`);
  await expect(title(page)).toHaveValue('Live brief');

  await title(page).fill('Draft-only title');
  await header(page).locator('.fb-record-panel-header__save--saveDraft').click();

  await expect
    .poll(async () => (await read(page, 'briefs', id, true)).title)
    .toBe('Draft-only title');

  await header(page).getByRole('button', { name: 'Mark complete' }).click();
  await expect.poll(async () => (await read(page, 'briefs', id, true)).done).toBe(true);

  await page.getByRole('button', { name: 'Undo' }).first().click();
  await expect.poll(async () => (await read(page, 'briefs', id, true)).done ?? false).toBe(false);

  expect((await read(page, 'briefs', id, true)).title).toBe('Draft-only title');
  expect((await read(page, 'briefs', id)).title).toBe('Live brief');
});

test('an autosave cut off by going offline saves once the browser is back online', async ({
  page,
  context,
}) => {
  const id = await create(page, 'journal', 'Offline base');

  await page.goto(`/collections/journal?record=${id}`);
  await expect(title(page)).toHaveValue('Offline base');

  let hold = true;
  const held: Array<() => Promise<void>> = [];

  await page.route('**/api/journal/**', async (route) => {
    if (hold && route.request().method() === 'PATCH') {
      held.push(() => route.abort('internetdisconnected'));

      return;
    }

    await route.fallback();
  });

  await title(page).fill('Typed as it went offline');
  await expect.poll(() => held.length).toBeGreaterThan(0);
  await context.setOffline(true);

  for (const abort of held.splice(0)) await abort();

  hold = false;

  await expect(offlineBanner(page)).toBeVisible();
  await expect(header(page).locator('.fb-record-panel-header__marker')).not.toHaveText('Saved');

  await context.setOffline(false);

  await expect
    .poll(async () => (await read(page, 'journal', id, true)).title, { timeout: 10_000 })
    .toBe('Typed as it went offline');
  await expect(header(page).locator('.fb-record-panel-header__marker')).toHaveText('Saved');
});

test('a read-only sidebar group renders whole, level with the property labels', async ({
  page,
}) => {
  const id = await create(page, 'briefs', 'Grouped brief', {
    _status: 'published',
    compliance: { approved: true, reviewer: 'Dana' },
  });

  await page.goto(`/collections/briefs?record=${id}`);
  await expect(title(page)).toHaveValue('Grouped brief');

  const group = panel(page).locator('#field-compliance');
  const properties = panel(page).locator('.fb-record-panel-properties');

  await expect(group).toBeVisible();
  await expect(group).toContainText('Checked by legal before release.');
  await expect(properties.locator('#field-compliance')).toHaveCount(0);
  await expect(properties.locator('#field-owner')).toHaveCount(1);
  await expect(group).toContainText('Dana');
  await expect(group.getByRole('textbox')).toHaveCount(0);

  const groupBox = (await group.boundingBox())!;
  const gridBox = (await properties.boundingBox())!;

  expect(Math.abs(groupBox.x - gridBox.x)).toBeLessThanOrEqual(1);
});

test('offline, the header cannot change the record', async ({ page, context }) => {
  const id = await create(page, 'briefs', 'Offline brief', { _status: 'published' });

  await page.goto(`/collections/briefs?record=${id}`);
  await expect(title(page)).toHaveValue('Offline brief');

  await context.setOffline(true);
  await expect(offlineBanner(page)).toBeVisible();
  await expect(header(page).getByRole('button', { name: 'Mark complete' })).toBeDisabled();

  await panel(page).getByRole('button', { name: 'More options' }).click();
  await expect(page.locator('#action-panel-duplicate')).toBeDisabled();
  await expect(page.locator('#action-panel-delete')).toBeDisabled();
});

test('Create new on an autosave collection switches the panel to the saved draft', async ({
  page,
}) => {
  const seed = await create(page, 'journal', 'Create seed');

  await page.goto(`/collections/journal?record=${seed}`);
  await expect(title(page)).toHaveValue('Create seed');
  await panel(page).getByRole('button', { name: 'More options' }).click();
  await page.locator('#action-panel-create').click();
  await expect(title(page)).toHaveValue('');
  await title(page).fill('Autosave created');

  const findCreated = async () => {
    const response = await page.request.get(
      '/api/journal?draft=true&where[title][equals]=Autosave%20created',
    );

    const { docs } = (await response.json()) as { docs: Array<{ id: number }> };

    return docs.map((doc) => doc.id);
  };

  await expect.poll(async () => (await findCreated()).length, { timeout: 10_000 }).toBe(1);
  const [createdId] = await findCreated();
  created.push({ collection: 'journal', id: createdId });
  await expect.poll(() => recordParam(page), { timeout: 10_000 }).toBe(String(createdId));
});

test('Create new on an autosave collection keeps keys typed while the draft loads', async ({
  page,
}) => {
  const seed = await create(page, 'journal', 'Seed typed at once');

  await page.goto(`/collections/journal?record=${seed}`);
  await expect(title(page)).toHaveValue('Seed typed at once');
  await panel(page).getByRole('button', { name: 'More options' }).click();
  await page.locator('#action-panel-create').click();
  await page.keyboard.type('Hello at once');
  await expect(title(page)).toHaveValue('Hello at once');
  await expect(title(page)).toBeFocused();
  await expect
    .poll(() => recordParam(page), { timeout: 10_000 })
    .toMatch(new RegExp(`^(?!${seed}$)\\d+$`));

  const id = Number(recordParam(page));
  created.push({ collection: 'journal', id });

  await expect
    .poll(async () => (await read(page, 'journal', id, true)).title, { timeout: 10_000 })
    .toBe('Hello at once');
});
