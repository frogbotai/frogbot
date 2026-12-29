import { expect, type Page, test } from '@playwright/test';

import { forgetViewSetup } from './__helpers/viewSetup';
import { prepareView } from './__helpers/viewShots';
import { timezoneId } from './fixtures/crm/shared';

test.use({ timezoneId });

type Doc = { id: number; priority?: string; start?: string; status?: string; title?: string };

const stamp = () => `${Date.now()}-${Math.round(Math.random() * 1e4)}`;

const group = (page: Page, label: string) =>
  page
    .locator('main.collection-view .fb-list-group')
    .filter({ has: page.locator('.fb-list-group__heading', { hasText: label }) });

const addInput = (scope: ReturnType<Page['locator']>) => scope.locator('.fb-list-add__input');

async function find(page: Page, collection: string, title: string): Promise<Doc[]> {
  const response = await page.request.get(
    `/api/${collection}?depth=0&limit=10&where[title][equals]=${encodeURIComponent(title)}`,
  );

  return ((await response.json()) as { docs: Doc[] }).docs;
}

let created: Array<[string, number]>;
let errors: string[];

test.beforeEach(async ({ page }) => {
  created = [];
  errors = [];
  page.on('pageerror', (error) => errors.push(error.message));

  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });

  page.on('response', async (response) => {
    const request = response.request();

    if (request.method() !== 'POST' || !response.ok()) return;

    const match = /\/api\/(tasks|activities)\?/.exec(response.url());

    if (!match) return;

    const body = (await response.json().catch(() => ({}))) as { doc?: { id: number } };

    if (body.doc) created.push([match[1], body.doc.id]);
  });

  await prepareView(page);
  await forgetViewSetup(page, 'tasks');
  await forgetViewSetup(page, 'activities');
});

test.afterEach(async ({ page }) => {
  for (const [collection, id] of created) await page.request.delete(`/api/${collection}/${id}`);

  await forgetViewSetup(page, 'tasks');
  await forgetViewSetup(page, 'activities');
  expect(errors).toEqual([]);
});

test('adds a task at the end of a group with its status, and keeps the caret for the next', async ({
  page,
}) => {
  const first = `Write tests ${stamp()}`;
  const second = `Second ${stamp()}`;

  await page.goto('/collections/tasks?groupBy=status');

  const waiting = group(page, 'Waiting');

  await waiting.getByRole('button', { name: 'Add task' }).click();
  await expect(addInput(waiting)).toBeFocused();
  await page.keyboard.type(first);
  await page.keyboard.press('Enter');

  await expect(addInput(waiting)).toBeFocused();
  await expect(addInput(waiting)).toHaveValue('');
  await page.keyboard.type(second);
  await page.keyboard.press('Enter');

  await expect.poll(async () => (await find(page, 'tasks', first))[0]?.status).toBe('waiting');
  await expect.poll(async () => (await find(page, 'tasks', second))[0]?.status).toBe('waiting');
  await expect(waiting.locator('tbody tr', { hasText: first })).toBeVisible();
  await expect(waiting.locator('tbody tr', { hasText: second })).toBeVisible();
  await expect(page.getByText(/^(task|2 tasks) added$/i)).toBeVisible();
});

test('the header "+ Add" opens the group\'s add row', async ({ page }) => {
  await page.goto('/collections/tasks?groupBy=status');

  const todo = group(page, 'To do');

  await todo.getByRole('button', { name: 'Add to To do' }).click();
  await expect(addInput(todo)).toBeFocused();
  await expect(page.locator('.drawer--is-open')).toHaveCount(0);
});

test('takes a value the filter fixes', async ({ page }) => {
  const title = `Filtered ${stamp()}`;

  await page.goto('/collections/tasks?groupBy=&where[priority][equals]=high');
  await page.getByRole('button', { name: 'Add task' }).click();
  await page.keyboard.type(title);
  await page.keyboard.press('Enter');

  await expect.poll(async () => (await find(page, 'tasks', title))[0]?.priority).toBe('high');
});

test('the group wins over the filter, an empty group opens its row, and an or fixes nothing', async ({
  page,
}) => {
  const title = `Group wins ${stamp()}`;

  await page.goto('/collections/tasks?groupBy=status&where[status][equals]=done');

  const todo = group(page, 'To do');

  await expect(todo.locator('.fb-list-group__count')).toHaveText('0');
  await expect(addInput(todo)).toBeVisible();
  await addInput(todo).click();
  await page.keyboard.type(title);
  await page.keyboard.press('Enter');

  await expect.poll(async () => (await find(page, 'tasks', title))[0]?.status).toBe('todo');

  const either = `Either ${stamp()}`;

  await page.goto(
    '/collections/tasks?groupBy=&where[or][0][priority][equals]=high&where[or][1][priority][equals]=low',
  );

  await page.getByRole('button', { name: 'Add task' }).click();
  await page.keyboard.type(either);
  await page.keyboard.press('Enter');

  await expect.poll(async () => (await find(page, 'tasks', either))[0]?.priority).toBe('medium');
});

test('Esc on an empty add row closes it and creates nothing', async ({ page }) => {
  const posts: string[] = [];

  page.on('request', (request) => {
    if (request.method() === 'POST' && /\/api\/tasks\?/.test(request.url())) {
      posts.push(request.url());
    }
  });

  await page.goto('/collections/tasks?groupBy=');
  await page.getByRole('button', { name: 'Add task' }).click();
  await expect(page.locator('.fb-list-add__input')).toBeFocused();
  await page.keyboard.press('Escape');

  await expect(page.locator('.fb-list-add__input')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Add task' })).toBeVisible();
  expect(posts).toEqual([]);
});

test('a required field shows as a picker in the add row and saves without the form', async ({
  page,
}) => {
  const title = `Kickoff ${stamp()}`;

  await page.goto('/collections/activities?groupBy=');
  await page.getByRole('button', { name: 'Add activity' }).click();
  await page.keyboard.type(title);
  await page.keyboard.press('Enter');

  const picker = page.locator('.fb-inline-add__picker[data-picker="start"]');

  await expect(picker).toHaveAttribute('data-invalid', '');
  expect(await find(page, 'activities', title)).toEqual([]);

  await picker.click();
  await page.locator('.fb-date-menu__chip').first().click();
  await expect(picker).not.toHaveAttribute('data-invalid', '');

  await page.locator('.fb-list-add__input').click();
  await page.keyboard.press('Enter');

  await expect.poll(async () => (await find(page, 'activities', title))[0]?.start).toBeTruthy();
  await expect(page.locator('.drawer--is-open, .fb-record-panel')).toHaveCount(0);
});

test('a cell menu opens at once while the record is slow to load', async ({ page }) => {
  const name = `slow ${stamp()}`;
  const response = await page.request.post('/api/tasks', { data: { title: name } });
  const { doc } = (await response.json()) as { doc: Doc };

  created.push(['tasks', doc.id]);
  await page.goto(`/collections/tasks?groupBy=&where[id][equals]=${doc.id}`);

  const row = page.locator('main.collection-view tbody tr', { hasText: name });

  let release = () => {};

  const held = new Promise<void>((resolve) => {
    release = resolve;
  });

  await page.route(new RegExp(`/api/tasks/${doc.id}\\?`), async (route) => {
    if (route.request().method() !== 'GET') return route.continue();

    await held;
    await route.continue();
  });

  await row.locator('td.cell-priority').click();
  await expect(page.locator('.fb-option-menu')).toBeVisible({ timeout: 500 });
  release();

  await page.locator('.fb-option-menu [role="option"]', { hasText: 'High' }).click();
  await expect(row.locator('td.cell-priority')).toContainText('High');
});

test('a value the server changes on save shows without flashing back', async ({ page }) => {
  const title = `lower ${stamp()}`;
  const original = `original ${stamp()}`;
  const response = await page.request.post('/api/tasks', { data: { title: original } });
  const { doc } = (await response.json()) as { doc: Doc };

  created.push(['tasks', doc.id]);

  await page.route(new RegExp(`/api/tasks/${doc.id}\\?`), async (route) => {
    const request = route.request();

    if (request.method() !== 'PATCH') return route.continue();

    const body = request.postData() ?? '';

    await route.continue({ postData: body.replace(title, title.toUpperCase()) });
  });

  await page.goto(`/collections/tasks?groupBy=&where[id][equals]=${doc.id}`);

  const cell = page.locator('tbody tr td.cell-title').first();

  await expect(cell).toContainText(original);

  await cell.hover();
  await cell.getByRole('button', { name: 'Rename' }).click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type(title);
  await page.keyboard.press('Enter');

  await page.evaluate(() => {
    const seen: string[] = [];
    const sample = () => {
      const td = document.querySelector<HTMLElement>('tbody tr td.cell-title');

      seen.push(td?.innerText ?? '');
      if (seen.length < 600) window.requestAnimationFrame(sample);
    };

    (window as unknown as { seen: string[] }).seen = seen;
    sample();
  });

  await expect(cell).toContainText(title.toUpperCase());

  const seen = await page.evaluate(() => (window as unknown as { seen: string[] }).seen);

  expect(seen.some((text) => text.includes(original))).toBe(false);
});

test('a row added under No value stays without a value, not the field default', async ({
  page,
}) => {
  const key = stamp();
  const seed = await page.request.post('/api/tasks?depth=0', {
    data: { priority: null, title: `Empty seed ${key}` },
  });

  const seeded = ((await seed.json()) as { doc: Doc }).doc;

  created.push(['tasks', seeded.id]);

  expect(seeded.priority ?? null).toBeNull();

  await page.goto(`/collections/tasks?groupBy=priority&where[title][like]=${key}`);

  const none = page
    .locator('main.collection-view .fb-list-group')
    .filter({ has: page.locator('tbody tr', { hasText: `Empty seed ${key}` }) });

  await none.getByRole('button', { name: 'Add task' }).click();

  const title = `No value add ${key}`;

  await expect(addInput(none)).toBeFocused();
  await page.keyboard.type(title);
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await find(page, 'tasks', title)).length).toBe(1);

  const [added] = await find(page, 'tasks', title);

  expect(added?.priority ?? null).toBeNull();
});
