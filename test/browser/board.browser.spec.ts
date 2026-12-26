import { expect, type Locator, type Page, type Request, test } from '@playwright/test';

import { installClock } from './__helpers/clock';
import {
  approvalsSlug,
  archivesSlug,
  milestonesSlug,
  photosSlug,
  projectsSlug,
  storiesSlug,
  tasksSlug,
} from './fixtures/question/shared';

type Story = { _order: string; id: number | string; status?: string | null; title: string };

let consoleErrors: string[];
let expectedErrors: RegExp[];

test.beforeEach(async ({ page }) => {
  consoleErrors = [];
  expectedErrors = [/net::ERR_TUNNEL_CONNECTION_FAILED/];

  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });

  page.on('pageerror', (error) => consoleErrors.push(error.message));

  expect((await page.request.post('/api/browser/reset')).ok()).toBe(true);
});

test.afterEach(() => {
  expect(
    consoleErrors.filter((message) => !expectedErrors.some((pattern) => pattern.test(message))),
  ).toEqual([]);
});

const column = (page: Page, label: string) =>
  page.locator(`.frog-board__column[aria-label="${label}"]`);

const count = (page: Page, label: string) =>
  column(page, label).locator('.frog-board__column-count');

const titles = (page: Page, label: string) =>
  column(page, label).locator('.frog-board__card:not(.frog-board__inline) .fb-card__title');

async function create(page: Page, data: Record<string, unknown>, slug = storiesSlug) {
  const response = await page.request.post(`/api/${slug}`, { data });

  expect(response.ok()).toBe(true);

  return ((await response.json()) as { doc: Story }).doc;
}

async function stored(page: Page, slug = storiesSlug) {
  const response = await page.request.get(`/api/${slug}?sort=_order&limit=0&depth=0`);

  return ((await response.json()) as { docs: Story[] }).docs;
}

async function drag(
  page: Page,
  source: Locator,
  target: Locator,
  edge: 'top' | 'middle',
  { settle = true } = {},
) {
  const from = (await source.boundingBox())!;
  const to = (await target.boundingBox())!;
  const startX = from.x + from.width / 2;
  const startY = from.y + from.height / 2;

  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + 8, startY + 8, { steps: 4 });

  await page.mouse.move(to.x + to.width / 2, edge === 'top' ? to.y + 6 : to.y + to.height / 2, {
    steps: 12,
  });

  await expect(
    target.locator(
      'xpath=ancestor-or-self::*[contains(concat(" ", normalize-space(@class), " "), " frog-board__column ")]',
    ),
  ).toHaveClass(/frog-board__column--placing/);

  await page.mouse.up();
  if (settle) await expect(page.locator('.frog-board__overlay')).toHaveCount(0);
}

const savedPreference = (page: Page) =>
  page.waitForResponse(
    (response) =>
      response.url().includes('/api/payload-preferences/') &&
      response.request().method() === 'POST',
  );

async function columnMenu(page: Page, label: string, item: string) {
  await page.getByRole('button', { name: `${label} column options` }).click();

  const saved = savedPreference(page);

  await page.getByRole('menuitem', { name: item }).click();
  expect((await saved).ok()).toBe(true);
}

test('adds cards in a row with Enter, in typing order, with the column value', async ({ page }) => {
  await page.goto(`/collections/${storiesSlug}`);
  await expect(count(page, 'Doing')).toHaveText('0');

  await page.getByRole('button', { name: 'Add a card to Doing' }).click();
  await page.keyboard.type('First');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Second');
  await page.keyboard.press('Enter');

  await expect(
    column(page, 'Doing').getByRole('textbox', { name: 'Card title' }).last(),
  ).toBeFocused();

  await page.keyboard.press('Escape');

  await expect(titles(page, 'Doing')).toHaveText(['First', 'Second']);
  await expect(count(page, 'Doing')).toHaveText('2');
  await expect(column(page, 'Doing').locator('.frog-board__inline')).toHaveCount(0);

  const docs = await stored(page);

  expect(docs.map(({ status, title }) => ({ status, title }))).toEqual([
    { status: 'doing', title: 'First' },
    { status: 'doing', title: 'Second' },
  ]);
});

test('discards a card on Escape and removes an empty one on blur', async ({ page }) => {
  await page.goto(`/collections/${storiesSlug}`);

  const add = page.getByRole('button', { name: 'Add a card to Todo' });
  const inline = column(page, 'Todo').locator('.frog-board__inline');

  await add.click();
  await page.keyboard.type('Never mind');
  await page.keyboard.press('Escape');
  await expect(inline).toHaveCount(0);

  await add.click();
  await expect(inline).toHaveCount(1);
  await page.locator('.collection-board').click({ position: { x: 2, y: 2 } });
  await expect(inline).toHaveCount(0);

  await add.click();
  await page.keyboard.type('Saved on blur');
  await page.locator('.collection-board').click({ position: { x: 2, y: 2 } });
  await expect(titles(page, 'Todo')).toHaveText(['Saved on blur']);
  await expect(inline).toHaveCount(0);
  expect((await stored(page)).map(({ title }) => title)).toEqual(['Saved on blur']);
});

test('keeps a failed card, rolls back the total and offers the form', async ({ page }) => {
  expectedErrors.push(/status of 400/);

  await page.route(`**/api/${storiesSlug}?depth=1`, (route) =>
    route.request().method() === 'POST'
      ? route.fulfill({
          contentType: 'application/json',
          json: { errors: [{ message: 'The server said no' }] },
          status: 400,
        })
      : route.continue(),
  );

  await page.goto(`/collections/${storiesSlug}`);
  await page.getByRole('button', { name: 'Add a card to Todo' }).click();
  await page.keyboard.type('Rejected');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');

  const failed = column(page, 'Todo').locator('.frog-board__inline--error');

  await expect(failed.getByRole('alert')).toContainText('The server said no');
  await expect(failed.getByRole('textbox')).toHaveValue('Rejected');
  await expect(count(page, 'Todo')).toHaveText('0');

  await page.unroute(`**/api/${storiesSlug}?depth=1`);
  await failed.getByRole('button', { name: 'Open form' }).click();

  const panel = page.locator('.fb-record-panel');

  await expect(panel.locator('#field-title')).toHaveValue('Rejected');
  await panel.locator('.fb-record-panel-header__save').click();

  await expect(titles(page, 'Todo')).toHaveText(['Rejected']);
  await expect(column(page, 'Todo').locator('.frog-board__inline')).toHaveCount(0);
  expect((await stored(page)).map(({ status, title }) => ({ status, title }))).toEqual([
    { status: 'todo', title: 'Rejected' },
  ]);
});

test('asks for a required field on the inline card, then adds the card with it', async ({
  page,
}) => {
  await page.goto(`/collections/${approvalsSlug}`);
  await page.getByRole('button', { name: 'Add a card to Doing' }).click();
  await page.keyboard.type('Budget');
  await page.keyboard.press('Enter');

  const draft = column(page, 'Doing').locator('.frog-board__inline');

  await expect(draft).toContainText('Add an approver');
  await expect(count(page, 'Doing')).toHaveText('0');

  await draft.getByRole('textbox', { name: 'Approver' }).fill('Ana');
  await draft.getByRole('textbox', { name: 'Card title' }).press('Enter');

  await expect(titles(page, 'Doing')).toHaveText(['Budget']);
  await expect(count(page, 'Doing')).toHaveText('1');
  await expect(page.locator('.fb-record-panel')).toHaveCount(0);

  const docs = (await stored(page, approvalsSlug)) as (Story & { approver?: string })[];

  expect(docs.map(({ approver, status, title }) => ({ approver, status, title }))).toEqual([
    { approver: 'Ana', status: 'doing', title: 'Budget' },
  ]);
});

test('adds a card with a related record found by search and a day from the calendar', async ({
  page,
}) => {
  const website = await create(page, { name: 'Website' }, projectsSlug);

  await create(page, { name: 'App' }, projectsSlug);
  await page.goto(`/collections/${milestonesSlug}`);
  await page.getByRole('button', { name: 'Add a card to Doing' }).click();

  const draft = column(page, 'Doing').locator('.frog-board__inline');

  await draft.getByRole('button', { name: 'Choose project' }).click();
  await page.getByRole('combobox', { name: 'Filter Project' }).press('Escape');
  await expect(draft.getByRole('button', { name: 'Choose project' })).toBeFocused();

  await page.keyboard.press('Enter');
  await page.getByRole('combobox', { name: 'Filter Project' }).fill('web');
  await expect(page.locator('.fb-option-menu').getByRole('option')).toHaveText(['Website']);
  await page.keyboard.press('Enter');
  await expect(draft.getByRole('button', { name: 'Project: Website' })).toBeFocused();

  await draft.getByRole('button', { name: 'Choose due' }).click();
  await page.getByRole('textbox', { name: 'Type a date' }).fill('2026-12-12');
  await page.keyboard.press('Enter');

  await draft.getByRole('textbox', { name: 'Card title' }).fill('Launch');
  await page.keyboard.press('Enter');

  await expect(titles(page, 'Doing')).toHaveText(['Launch']);
  await expect(draft.getByRole('button', { name: 'Project: Website' })).toBeVisible();

  expect(await stored(page, milestonesSlug)).toMatchObject([
    { due: '2026-12-12T12:00:00.000Z', project: website.id, status: 'doing', title: 'Launch' },
  ]);
});

const pixel = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

async function createApprovalWithPhoto(page: Page) {
  const photo = await page.request.post(`/api/${photosSlug}`, {
    multipart: {
      _payload: JSON.stringify({ alt: 'Launch photo' }),
      file: { buffer: pixel, mimeType: 'image/png', name: 'launch.png' },
    },
  });

  expect(photo.ok()).toBe(true);
  const { doc } = (await photo.json()) as { doc: { id: number | string } };

  return create(
    page,
    { approver: 'Ada', photo: doc.id, status: 'todo', title: 'Launch plan' },
    approvalsSlug,
  );
}

test('keeps a card image after a save in the record panel', async ({ page }) => {
  await createApprovalWithPhoto(page);
  await page.goto(`/collections/${approvalsSlug}`);

  const cardTitled = (title: string) =>
    column(page, 'Todo').locator('.frog-board__card', {
      has: page.locator('.fb-card__title', { hasText: new RegExp(`^${title}$`) }),
    });

  await expect(cardTitled('Launch plan').locator('.fb-card__image img')).toHaveAttribute(
    'src',
    /\/api\/photos\/file\//,
  );

  await cardTitled('Launch plan').locator('.fb-card__title').click();

  const panel = page.locator('.fb-record-panel');

  await expect(panel.locator('#field-title')).toHaveValue('Launch plan');
  await panel.locator('#field-title').fill('Launch plan v2');
  await panel.locator('.fb-record-panel-header__save').click();

  const saved = cardTitled('Launch plan v2');

  await expect(saved).toHaveCount(1);
  await expect(saved.locator('.fb-card__image img')).toHaveAttribute(
    'src',
    /\/api\/photos\/file\//,
  );
});

test('offers no Add without create access', async ({ page }) => {
  await page.goto(`/collections/${archivesSlug}`);

  await expect(column(page, 'Todo')).toBeVisible();
  await expect(page.locator('.frog-board__add')).toHaveCount(0);
});

test("marks each card's left edge with its color field's option color", async ({ page }) => {
  await create(page, { status: 'done', title: 'Shipped' }, tasksSlug);
  await create(page, { status: 'backlog', title: 'Someday' }, tasksSlug);
  await page.goto(`/collections/${tasksSlug}/board`);

  const card = (title: string) => page.locator('.frog-board__card', { hasText: title });
  const edge = (title: string) =>
    card(title).evaluate((element) =>
      getComputedStyle(element).getPropertyValue('--frog-board-card-edge').trim(),
    );

  await expect(card('Shipped')).toHaveClass(/frog-board__card--edged/);
  await expect(card('Someday')).toHaveClass(/frog-board__card--edged/);
  expect(await edge('Shipped')).not.toBe(await edge('Someday'));
});

test('saves a reorder inside a column across a reload', async ({ page }) => {
  for (const title of ['A', 'B', 'C']) await create(page, { status: 'todo', title });

  await page.goto(`/collections/${storiesSlug}`);
  await expect(titles(page, 'Todo')).toHaveText(['A', 'B', 'C']);

  const response = page.waitForResponse((res) => res.url().endsWith('/api/reorder'));

  await drag(page, titles(page, 'Todo').nth(2), titles(page, 'Todo').nth(0), 'top');
  expect((await response).ok()).toBe(true);

  await expect(titles(page, 'Todo')).toHaveText(['C', 'A', 'B']);
  await page.reload();
  await expect(titles(page, 'Todo')).toHaveText(['C', 'A', 'B']);
});

test('shows true totals past one page and keeps them right after a move', async ({ page }) => {
  for (let index = 0; index < 20; index += 1) {
    await create(page, { status: 'todo', title: `Story ${String(index).padStart(2, '0')}` });
  }

  await page.goto(`/collections/${storiesSlug}`);

  await expect(count(page, 'Todo')).toHaveText('20');
  await expect(count(page, 'Done')).toHaveText('0');
  const empty = column(page, 'Done').locator('.frog-board__empty');
  await expect(empty).toBeVisible();
  await expect(empty).toHaveCSS('border-top-width', '0px');

  await drag(page, titles(page, 'Todo').first(), column(page, 'Done'), 'middle');

  await expect(count(page, 'Todo')).toHaveText('19');
  await expect(count(page, 'Done')).toHaveText('1');
  await expect(titles(page, 'Done')).toHaveText(['Story 00']);
  await expect(empty).toHaveCount(0);
  await expect
    .poll(async () => (await stored(page)).filter(({ status }) => status === 'done').length)
    .toBe(1);
});

test('collapses, hides and restores columns, remembered after a reload', async ({ page }) => {
  await create(page, { status: 'todo', title: 'Only' });
  await page.goto(`/collections/${storiesSlug}`);

  await columnMenu(page, 'Todo', 'Collapse column');

  const strip = page.getByRole('button', { name: 'Expand Todo' });

  await expect(strip).toBeVisible();
  await expect(strip).toContainText('1');
  expect((await column(page, 'Todo').boundingBox())!.width).toBeLessThan(60);

  await columnMenu(page, 'Doing', 'Hide column');
  await expect(column(page, 'Doing')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Hidden · 1' })).toBeVisible();

  await page.reload();
  await expect(page.getByRole('button', { name: 'Expand Todo' })).toBeVisible();
  await expect(column(page, 'Doing')).toHaveCount(0);

  await page.getByRole('button', { name: 'Hidden · 1' }).click();

  const shown = savedPreference(page);

  await page.getByRole('menuitem', { name: 'Show Doing' }).click();
  expect((await shown).ok()).toBe(true);
  await expect(column(page, 'Doing')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Hidden/ })).toHaveCount(0);

  const expanded = savedPreference(page);

  await page.getByRole('button', { name: 'Expand Todo' }).click();
  expect((await expanded).ok()).toBe(true);
  await expect(titles(page, 'Todo')).toHaveText(['Only']);

  await page.reload();
  await expect(titles(page, 'Todo')).toHaveText(['Only']);
  await expect(column(page, 'Doing')).toBeVisible();
});

test('keeps the total right when a move refreshes it during an inline save', async ({ page }) => {
  await create(page, { status: 'todo', title: 'a' });
  await create(page, { status: 'todo', title: 'b' });
  await page.goto(`/collections/${storiesSlug}`);
  await expect(count(page, 'Todo')).toHaveText('2');

  let release = () => {};

  const held = new Promise<void>((resolve) => (release = resolve));

  await page.route(`**/api/${storiesSlug}?depth=1`, async (route) => {
    if (route.request().method() === 'POST') await held;
    await route.continue();
  });

  await page.getByRole('button', { name: 'Add a card to Todo' }).click();
  await page.keyboard.type('Held');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await expect(count(page, 'Todo')).toHaveText('3');

  const refreshed = page.waitForResponse((response) => response.url().includes('/aggregate'));

  await drag(page, titles(page, 'Todo').first(), column(page, 'Doing'), 'middle');
  await refreshed;
  await expect(count(page, 'Todo')).toHaveText('2');

  release();

  await expect(titles(page, 'Todo')).toHaveText(['b', 'Held']);
  await expect(count(page, 'Todo')).toHaveText('2');
  await expect(count(page, 'Doing')).toHaveText('1');
});

test('search filters every column, its count and its next page, and clearing brings all back', async ({
  page,
}) => {
  await page.route('**/favicon.ico', (route) => route.fulfill({ status: 204 }));

  for (let index = 0; index < 7; index += 1) {
    await create(page, { status: 'todo', title: `Pricing ${index}` });
  }

  await create(page, { status: 'todo', title: 'Roadmap' });
  await create(page, { status: 'done', title: 'Pricing page' });
  await create(page, { status: 'done', title: 'Launch notes' });

  await page.goto(`/collections/${storiesSlug}`);
  await expect(count(page, 'Todo')).toHaveText('8');
  await expect(count(page, 'Done')).toHaveText('2');

  await page
    .locator('main.collection-view')
    .getByPlaceholder(/search/i)
    .first()
    .fill('pricing');

  await page.waitForURL(/search=pricing/);

  await expect(count(page, 'Todo')).toHaveText('7');
  await expect(count(page, 'Done')).toHaveText('1');
  await expect(titles(page, 'Done')).toHaveText(['Pricing page']);

  const body = column(page, 'Todo').locator('.frog-board__column-scroll');

  await body.evaluate((element) => element.scrollTo(0, element.scrollHeight));
  await expect(titles(page, 'Todo')).toHaveCount(7);
  await expect(titles(page, 'Todo').filter({ hasText: 'Roadmap' })).toHaveCount(0);

  await page
    .locator('main.collection-view')
    .getByPlaceholder(/search/i)
    .first()
    .fill('');

  await expect(count(page, 'Todo')).toHaveText('8');
  await expect(titles(page, 'Done')).toHaveText(['Pricing page', 'Launch notes']);
});

function columnQuery(request: Request, text: string) {
  const query = decodeURIComponent(request.postData() ?? '');

  return new RegExp(`\\[like\\]=${text}(&|$)`).test(query) && query.includes('[equals]=todo');
}

async function holdStaleColumn(page: Page) {
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  const counts = { current: 0, held: 0, stale: 0 };

  const onDone = (request: Request) => {
    if (columnQuery(request, 'pri')) counts.stale += 1;
    if (columnQuery(request, 'pricing')) counts.current += 1;
  };

  page.on('requestfinished', onDone);
  page.on('requestfailed', onDone);

  await page.route(`**/api/${storiesSlug}`, async (route) => {
    if (!columnQuery(route.request(), 'pri')) return route.continue();
    counts.held += 1;
    await released;
    await route.continue().catch(() => undefined);
  });

  return { counts, release };
}

test('a slow reply for an earlier keystroke never replaces the current search results', async ({
  page,
}) => {
  await page.route('**/favicon.ico', (route) => route.fulfill({ status: 204 }));
  await create(page, { status: 'todo', title: 'Pricing one' });
  await create(page, { status: 'todo', title: 'Prime time' });
  await create(page, { status: 'todo', title: 'Roadmap' });

  const stale = await holdStaleColumn(page);

  await page.goto(`/collections/${storiesSlug}`);
  await expect(count(page, 'Todo')).toHaveText('3');

  const searchBox = page
    .locator('main.collection-view')
    .getByPlaceholder(/search/i)
    .first();

  await searchBox.fill('pri');
  await page.waitForURL(/search=pri/);
  await expect.poll(() => stale.counts.held).toBeGreaterThan(0);
  await searchBox.fill('pricing');
  await page.waitForURL(/search=pricing/);
  await expect.poll(() => stale.counts.current).toBeGreaterThanOrEqual(stale.counts.held);
  await expect(count(page, 'Todo')).toHaveText('1');
  await expect(titles(page, 'Todo')).toHaveText(['Pricing one']);

  stale.release();
  await expect.poll(() => stale.counts.stale).toBe(stale.counts.held);
  // eslint-disable-next-line playwright/no-wait-for-timeout -- a reply that must never render has no condition to wait for, so give it time to land
  await page.waitForTimeout(500);
  await expect(titles(page, 'Todo')).toHaveText(['Pricing one']);
});

function holdSaves(page: Page) {
  let release = () => {};

  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });

  const patches: { done: boolean; status?: unknown }[] = [];

  const ready = page.route(`**/api/${storiesSlug}/*`, async (route) => {
    if (route.request().method() !== 'PATCH') return route.fallback();

    const entry = {
      done: false,
      status: (route.request().postDataJSON() as { status?: unknown }).status,
    };

    patches.push(entry);
    await gate;
    await route.continue();
    entry.done = true;
  });

  return { patches, ready, release };
}

async function watchCard(page: Page, title: string) {
  await page.evaluate((name) => {
    const frames: number[] = [];

    (window as unknown as { cardFrames: number[] }).cardFrames = frames;

    const sample = () => {
      const shown = [...document.querySelectorAll('.frog-board__column')].filter((element) =>
        [...element.querySelectorAll('.frog-board__card .fb-card__title')].some(
          (card) => card.textContent === name,
        ),
      ).length;

      frames.push(shown);
      requestAnimationFrame(sample);
    };

    requestAnimationFrame(sample);
  }, title);
}

const cardFrames = (page: Page) =>
  page.evaluate(() => (window as unknown as { cardFrames: number[] }).cardFrames);

test('a dropped card stays in its new column, never in two or none, while a slow save and refetch run', async ({
  page,
}) => {
  await create(page, { status: 'todo', title: 'Slow' });
  await page.goto(`/collections/${storiesSlug}`);
  await expect(titles(page, 'Todo')).toHaveText(['Slow']);

  const saves = holdSaves(page);

  await saves.ready;
  await drag(page, titles(page, 'Todo').first(), column(page, 'Done'), 'middle');

  await expect(titles(page, 'Done')).toHaveText(['Slow']);
  await watchCard(page, 'Slow');
  await expect(titles(page, 'Todo')).toHaveCount(0);
  await expect(count(page, 'Done')).toHaveText('1');

  const refetched = page.waitForResponse(
    (response) =>
      response.url().endsWith(`/api/${storiesSlug}`) && response.request().method() === 'POST',
  );

  saves.release();
  await refetched;
  await expect.poll(() => saves.patches.every(({ done }) => done)).toBe(true);
  await expect(titles(page, 'Done')).toHaveText(['Slow']);
  expect((await cardFrames(page)).filter((shown) => shown !== 1)).toEqual([]);

  await page.reload();
  await expect(titles(page, 'Done')).toHaveText(['Slow']);
});

test('sends one save per card at a time, and the latest move after it', async ({ page }) => {
  await create(page, { status: 'todo', title: 'Twice' });
  await page.goto(`/collections/${storiesSlug}`);

  const saves = holdSaves(page);

  await saves.ready;
  await drag(page, titles(page, 'Todo').first(), column(page, 'Doing'), 'middle');
  await expect(titles(page, 'Doing')).toHaveText(['Twice']);
  await drag(page, titles(page, 'Doing').first(), column(page, 'Done'), 'middle');
  await expect(titles(page, 'Done')).toHaveText(['Twice']);

  expect(saves.patches.map(({ status }) => status)).toEqual(['doing']);

  saves.release();
  await expect.poll(() => saves.patches.map(({ status }) => status)).toEqual(['doing', 'done']);
  await expect.poll(() => saves.patches.every(({ done }) => done)).toBe(true);
  await expect(titles(page, 'Done')).toHaveText(['Twice']);
  await expect.poll(async () => (await stored(page))[0]?.status).toBe('done');
});

test('a failed save returns the card to its column with the error and Retry', async ({ page }) => {
  expectedErrors.push(/status of 500/);
  await create(page, { status: 'todo', title: 'Refused' });
  await page.goto(`/collections/${storiesSlug}`);

  let fail = true;

  await page.route(`**/api/${storiesSlug}/*`, (route) =>
    route.request().method() === 'PATCH' && fail
      ? route.fulfill({ json: { errors: [{ message: 'Not today' }] }, status: 500 })
      : route.fallback(),
  );

  await drag(page, titles(page, 'Todo').first(), column(page, 'Done'), 'middle');

  const toast = page.locator('.payload-toast-item', { hasText: "Couldn't save" });

  await expect(toast).toBeVisible();
  await expect(titles(page, 'Todo')).toHaveText(['Refused']);
  await expect(count(page, 'Todo')).toHaveText('1');

  fail = false;
  await toast.getByRole('button', { name: 'Retry' }).click();
  await expect(titles(page, 'Done')).toHaveText(['Refused']);
  await expect.poll(async () => (await stored(page))[0]?.status).toBe('done');
});

const undoToast = (page: Page, text: string | RegExp) =>
  page.locator('.payload-toast-item.fb-undo-toast', { hasText: text });

test('a move offers Undo, and quick moves merge into one toast that puts every card back', async ({
  page,
}) => {
  await create(page, { status: 'todo', title: 'First' });
  await create(page, { status: 'todo', title: 'Second' });
  await page.goto(`/collections/${storiesSlug}`);

  await drag(page, titles(page, 'Todo').first(), column(page, 'Done'), 'middle');
  await expect(undoToast(page, 'Moved First to Done')).toBeVisible();

  await drag(page, titles(page, 'Todo').first(), column(page, 'Done'), 'middle');

  const merged = undoToast(page, '2 stories moved');

  await expect(merged).toBeVisible();
  await expect(page.locator('.fb-undo-toast')).toHaveCount(1);

  await merged.getByRole('button', { name: 'Undo' }).click();
  await expect(titles(page, 'Todo')).toHaveText(['First', 'Second']);
  await expect(titles(page, 'Done')).toHaveCount(0);
  await expect(merged).toHaveCount(0);
  await expect
    .poll(async () => (await stored(page)).map(({ status }) => status))
    .toEqual(['todo', 'todo']);
});

test('deleting from the panel in a trash collection skips the confirm, and Undo restores it', async ({
  page,
}) => {
  await create(page, { status: 'todo', title: 'Keep me' });
  await page.goto(`/collections/${storiesSlug}`);
  await titles(page, 'Todo').first().click();

  const panel = page.locator('.fb-record-panel');

  await expect(panel.locator('#field-title')).toHaveValue('Keep me');
  await panel.getByRole('button', { name: 'More options' }).click();
  await page.locator('#action-panel-delete').click();

  await expect(page.locator(`#fb-record-panel-delete-${storiesSlug}`)).toHaveCount(0);
  await expect(panel).toHaveCount(0);
  await expect(titles(page, 'Todo')).toHaveCount(0);
  await expect.poll(async () => (await stored(page)).length).toBe(0);

  const toast = undoToast(page, 'Story deleted');

  await toast.getByRole('button', { name: 'Undo' }).click();
  await expect(titles(page, 'Todo')).toHaveText(['Keep me']);
  await expect(panel.locator('#field-title')).toHaveValue('Keep me');
  await expect
    .poll(async () => (await stored(page)).map(({ title }) => title))
    .toEqual(['Keep me']);
});

test('panel delete then Undo puts the card back in its old spot, before any reload', async ({
  page,
}) => {
  for (const title of ['Alpha', 'Bravo', 'Charlie']) await create(page, { status: 'todo', title });

  await page.goto(`/collections/${storiesSlug}`);
  await expect(titles(page, 'Todo')).toHaveCount(3);

  const order = await titles(page, 'Todo').allInnerTexts();

  await titles(page, 'Todo').first().click();

  const panel = page.locator('.fb-record-panel');

  await expect(panel.locator('#field-title')).toHaveValue(order[0]);
  await panel.getByRole('button', { name: 'More options' }).click();
  await page.locator('#action-panel-delete').click();
  await expect(titles(page, 'Todo')).toHaveCount(2);
  await undoToast(page, 'Story deleted').getByRole('button', { name: 'Undo' }).click();
  await expect(titles(page, 'Todo')).toHaveCount(3);
  await expect(titles(page, 'Todo')).toHaveText(order);
});

test('an undo toast stays while hovered, closes 5 s after leaving, and fits a phone', async ({
  page,
}) => {
  await installClock(page);
  await page.setViewportSize({ height: 844, width: 390 });
  await create(page, { status: 'todo', title: 'Phone' });
  await page.goto(`/collections/${storiesSlug}`);
  await titles(page, 'Todo').first().click();
  await page.locator('.fb-record-panel').getByRole('button', { name: 'More options' }).click();
  await page.locator('#action-panel-delete').click();

  const toast = undoToast(page, 'Story deleted');

  await toast.hover();
  await page.clock.runFor(10_000);
  await expect(toast).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(toast).toBeVisible();

  const box = (await toast.boundingBox())!;
  const undo = (await toast.getByRole('button', { name: 'Undo' }).boundingBox())!;

  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  expect(undo.height).toBeGreaterThanOrEqual(24);

  await page.mouse.move(195, 100);
  await page.clock.runFor(4_000);
  await expect(toast).toBeVisible();
  await page.clock.runFor(1_500);
  await expect(toast).toHaveCount(0);
});

test('asks before closing the tab while a save is pending', async ({ page }) => {
  await create(page, { status: 'todo', title: 'Leaving' });
  await page.goto(`/collections/${storiesSlug}`);

  const saves = holdSaves(page);

  await saves.ready;
  await drag(page, titles(page, 'Todo').first(), column(page, 'Done'), 'middle');
  await expect(titles(page, 'Done')).toHaveText(['Leaving']);

  const dialog = page.waitForEvent('dialog');

  await page.close({ runBeforeUnload: true });

  const asked = await dialog;

  expect(asked.type()).toBe('beforeunload');
  await asked.dismiss();
  saves.release();
});

test('waits for a pending save before leaving through the sidebar', async ({ page }) => {
  await create(page, { status: 'todo', title: 'Then go' });
  await page.goto(`/collections/${storiesSlug}`);

  const saves = holdSaves(page);

  await saves.ready;
  await drag(page, titles(page, 'Todo').first(), column(page, 'Done'), 'middle');
  await expect(titles(page, 'Done')).toHaveText(['Then go']);

  await page.locator(`a[href$="/collections/${tasksSlug}"]`).first().click();
  await expect(page.locator('.fb-save-status__pill')).toHaveText('Saving…');
  await expect(page).toHaveURL(new RegExp(`/collections/${storiesSlug}`));

  saves.release();
  await expect(page).toHaveURL(new RegExp(`/collections/${tasksSlug}`));
  await expect.poll(async () => (await stored(page))[0]?.status).toBe('done');
});

test('a card rings on keyboard focus only, and names itself with its column', async ({ page }) => {
  await create(page, { status: 'todo', title: 'Write the pricing FAQ' });
  await page.goto(`/collections/${storiesSlug}`);

  const card = column(page, 'Todo').locator('.frog-board__card', {
    hasText: 'Write the pricing FAQ',
  });

  await expect(card).toHaveAttribute('aria-label', 'Write the pricing FAQ, Todo');
  await expect(card).toHaveAttribute('aria-roledescription', 'card');

  await expect(card).not.toHaveCSS('outline-style', 'solid');
  await card.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(card).toBeFocused();
  await expect(card).toHaveCSS('outline-style', 'solid');
});

async function hold(page: Page, source: Locator) {
  const from = (await source.boundingBox())!;
  const x = from.x + from.width / 2;
  const y = from.y + from.height / 2;

  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 8, y + 8, { steps: 4 });
}

const sortedBy = (page: Page, sort: string) =>
  page.goto(`/collections/${storiesSlug}?sort=${sort}`);

test('a sorted board takes the whole column, says how it sorts, and flashes the card where it lands', async ({
  page,
}) => {
  for (const title of ['Alpha', 'Charlie']) await create(page, { status: 'done', title });

  await create(page, { status: 'todo', title: 'Bravo' });
  await sortedBy(page, 'title');
  await expect(titles(page, 'Done')).toHaveText(['Alpha', 'Charlie']);

  await hold(page, titles(page, 'Todo').first());

  const done = (await column(page, 'Done').boundingBox())!;

  await page.mouse.move(done.x + done.width / 2, done.y + done.height / 2, { steps: 12 });

  const target = column(page, 'Done').locator('.frog-board__drop-target');

  await expect(target).toContainText('Drop to move to Done');
  await expect(target).toContainText('Sorted by Title ↑');
  await expect(column(page, 'Done').locator('.frog-board__placeholder')).toHaveCount(0);

  await page.mouse.up();

  await expect(titles(page, 'Done')).toHaveText(['Alpha', 'Bravo', 'Charlie']);
  await expect(column(page, 'Done').locator('.frog-board__virtual-row--flash')).toContainText(
    'Bravo',
  );
  await expect(column(page, 'Done').locator('.frog-board__virtual-row--flash')).toHaveCount(0, {
    timeout: 3000,
  });
});

test('dragging inside a sorted column hints at Manual and leaves the card where it was', async ({
  page,
}) => {
  for (const title of ['Alpha', 'Bravo', 'Charlie']) await create(page, { status: 'todo', title });

  await sortedBy(page, 'title');
  await expect(titles(page, 'Todo')).toHaveText(['Alpha', 'Bravo', 'Charlie']);

  const writes: string[] = [];

  page.on('request', (request) => {
    if (['PATCH', 'POST'].includes(request.method()) && request.url().includes('/api/')) {
      writes.push(request.url());
    }
  });

  await hold(page, titles(page, 'Todo').nth(2));

  const first = (await titles(page, 'Todo').first().boundingBox())!;

  await page.mouse.move(first.x + 20, first.y + 4, { steps: 8 });

  const hint = page.locator('.frog-board__hint');

  await expect(hint).toHaveText('Sorted by Title ↑: switch Sort to Manual to reorder');
  await expect(column(page, 'Todo').locator('.frog-board__placeholder')).toHaveCount(0);

  await page.mouse.up();

  await expect(hint).toHaveCount(0);
  await expect(titles(page, 'Todo')).toHaveText(['Alpha', 'Bravo', 'Charlie']);
  expect(writes.filter((url) => !url.includes('payload-preferences'))).toEqual([]);
});

test('on a manual board, a drop on a column header puts the card first', async ({ page }) => {
  for (const title of ['Shipped A', 'Shipped B']) await create(page, { status: 'done', title });

  await create(page, { status: 'todo', title: 'Mover' });
  await page.goto(`/collections/${storiesSlug}`);
  await expect(titles(page, 'Done')).toHaveText(['Shipped A', 'Shipped B']);

  await hold(page, titles(page, 'Todo').first());

  const header = (await column(page, 'Done').locator('.frog-board__column-header').boundingBox())!;

  await page.mouse.move(header.x + 40, header.y + header.height / 2, { steps: 12 });
  await expect(column(page, 'Done').locator('.frog-board__column-header--over')).toBeVisible();
  await expect(column(page, 'Done').getByText('Move to top')).toBeVisible();

  const response = page.waitForResponse((res) => res.url().endsWith('/api/reorder'));

  await page.mouse.up();
  expect((await response).ok()).toBe(true);

  await expect(titles(page, 'Done')).toHaveText(['Mover', 'Shipped A', 'Shipped B']);
  await page.reload();
  await expect(titles(page, 'Done')).toHaveText(['Mover', 'Shipped A', 'Shipped B']);
});

test('a drop on a collapsed strip puts the card first, keeps it folded, and Show opens it', async ({
  page,
}) => {
  await create(page, { status: 'done', title: 'Shipped' });
  await create(page, { status: 'todo', title: 'Folded in' });
  await page.goto(`/collections/${storiesSlug}`);
  await columnMenu(page, 'Done', 'Collapse column');

  const strip = column(page, 'Done');

  await expect(strip.locator('.frog-board__column-count')).toHaveText('1');
  await hold(page, titles(page, 'Todo').first());

  const box = (await strip.boundingBox())!;

  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 12 });
  await expect(strip).toHaveClass(/frog-board__column--placing/);
  await expect(strip.locator('.frog-board__column-count')).toHaveText('2');

  await page.mouse.up();

  await expect(strip.locator('.frog-board__column-count')).toHaveText('2');
  await expect(page.getByRole('button', { name: 'Expand Done' })).toBeVisible();

  const toast = undoToast(page, 'Moved Folded in to Done');

  await toast.getByRole('button', { name: 'Show' }).click();
  await expect(titles(page, 'Done')).toHaveText(['Folded in', 'Shipped']);
});

test('a card can be picked up again while it is still settling from the last drop', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const animate = Element.prototype.animate;

    Element.prototype.animate = function (keyframes, options) {
      return animate.call(
        this,
        keyframes,
        typeof options === 'object'
          ? { ...options, duration: Number(options.duration) * 10 }
          : options,
      );
    };
  });

  await create(page, { status: 'todo', title: 'Again' });
  await page.goto(`/collections/${storiesSlug}`);

  await drag(page, titles(page, 'Todo').first(), column(page, 'Doing'), 'middle', {
    settle: false,
  });

  const card = titles(page, 'Doing').first();
  const landing = column(page, 'Doing')
    .locator('.frog-board__card:not(.frog-board__inline)')
    .first();

  const settling = page.locator('.frog-board__overlay');

  await expect
    .poll(
      async () => {
        const [overlay, slot] = [await settling.boundingBox(), await landing.boundingBox()];

        return Boolean(
          overlay &&
          slot &&
          Math.abs(overlay.x - slot.x) < slot.width / 4 &&
          Math.abs(overlay.y - slot.y) < slot.height / 4,
        );
      },
      { intervals: [50] },
    )
    .toBe(true);

  await drag(page, card, column(page, 'Done'), 'middle');

  await expect(titles(page, 'Done')).toHaveText(['Again']);
  await expect.poll(async () => (await stored(page))[0]?.status).toBe('done');
});

test('Esc mid-drag puts the card back where it started', async ({ page }) => {
  for (const title of ['A', 'B']) await create(page, { status: 'todo', title });

  await page.goto(`/collections/${storiesSlug}`);
  await hold(page, titles(page, 'Todo').first());

  const done = (await column(page, 'Done').boundingBox())!;

  await page.mouse.move(done.x + done.width / 2, done.y + 80, { steps: 8 });
  await page.keyboard.press('Escape');
  await page.mouse.up();

  await expect(titles(page, 'Todo')).toHaveText(['A', 'B']);
  await expect(titles(page, 'Done')).toHaveCount(0);
});

test('holding a card near the bottom of a column scrolls it', async ({ page }) => {
  await page.setViewportSize({ height: 900, width: 1280 });

  for (let index = 0; index < 30; index += 1) {
    await create(page, { status: 'done', title: `Done ${String(index).padStart(2, '0')}` });
  }

  await create(page, { status: 'todo', title: 'Scroller' });
  await page.goto(`/collections/${storiesSlug}`);

  const scroller = column(page, 'Done').locator('.frog-board__column-scroll');

  await expect(titles(page, 'Done').first()).toBeVisible();
  await expect
    .poll(() =>
      scroller.evaluate((element) => {
        element.scrollTo(0, element.scrollHeight);

        return element.scrollHeight > element.clientHeight;
      }),
    )
    .toBe(true);

  await scroller.evaluate((element) => element.scrollTo(0, 0));
  await expect.poll(() => scroller.evaluate((element) => element.scrollTop)).toBe(0);

  await hold(page, titles(page, 'Todo').first());

  const box = (await scroller.boundingBox())!;

  await page.mouse.move(box.x + box.width / 2, box.y + box.height - 20, { steps: 8 });
  await expect.poll(() => scroller.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);

  await page.keyboard.press('Escape');
  await page.mouse.up();
});

test('columns run to the window and panel edges, with the gutter only before the first and after the last', async ({
  page,
}) => {
  await page.setViewportSize({ height: 800, width: 1720 });
  await create(page, { status: 'todo', title: 'Edge card' });
  await page.goto(`/collections/${storiesSlug}`);

  const board = page.locator('.frog-board');
  const columns = page.locator('.frog-board__column');
  const box = async (locator: Locator) => {
    const { width, x, y } = (await locator.boundingBox())!;

    return { left: Math.round(x), right: Math.round(x + width), top: Math.round(y) };
  };

  await expect(titles(page, 'Todo')).toHaveText(['Edge card']);

  const view = await box(page.locator('.collection-view'));
  const toolbar = (await page.locator('.view-controls').boundingBox())!;
  const first = await box(columns.first());
  const gutter = first.left - view.left;

  expect((await box(board)).right).toBe(1720);
  expect(first.left).toBe((await box(page.locator('.fb-view-tabs'))).left);
  expect(first.top - Math.round(toolbar.y + toolbar.height)).toBeGreaterThanOrEqual(12);

  await titles(page, 'Todo').first().click();

  const panel = page.locator('.fb-record-panel');

  await expect(panel).toBeVisible();
  await expect.poll(async () => (await box(board)).right - (await box(panel)).left).toBe(0);

  await board.evaluate((element) => {
    element.scrollLeft = element.scrollWidth;
  });

  const { right } = await box(board);

  await expect
    .poll(async () => right - (await box(board.locator('> :last-child'))).right)
    .toBe(gutter);
});

test.describe('on a phone', () => {
  test.use({ hasTouch: true, viewport: { height: 844, width: 390 } });

  type Touch = 'touchEnd' | 'touchMove' | 'touchStart';

  async function touchscreen(page: Page) {
    const client = await page.context().newCDPSession(page);

    return (type: Touch, x: number, y: number) =>
      client.send('Input.dispatchTouchEvent', {
        touchPoints: type === 'touchEnd' ? [] : [{ x, y }],
        type,
      });
  }

  test('shows one column per screen with a chip strip that follows and jumps', async ({ page }) => {
    await create(page, { status: 'todo', title: 'Phone card' });
    await page.goto(`/collections/${storiesSlug}`);

    const chips = page.getByRole('toolbar', { name: 'Columns' });

    await expect
      .poll(async () => Math.round((await column(page, 'Todo').boundingBox())!.width))
      .toBe(390 - 48);

    await expect
      .poll(async () => {
        const tools = (await page.locator('.fb-phone-tools').boundingBox())!;

        return (await chips.boundingBox())!.y - (tools.y + tools.height);
      })
      .toBeGreaterThanOrEqual(12);

    await expect(chips.getByRole('button', { name: /Todo/ })).toHaveAttribute(
      'aria-current',
      'true',
    );

    await chips.getByRole('button', { name: /Doing/ }).click();

    await expect(chips.getByRole('button', { name: /Doing/ })).toHaveAttribute(
      'aria-current',
      'true',
    );

    await expect
      .poll(async () => {
        const doing = (await column(page, 'Doing').boundingBox())!;

        return Math.abs(doing.x + doing.width / 2 - 195);
      })
      .toBeLessThan(4);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      390,
    );
  });

  test('a long press lifts a card, the right edge flips to the next column, and the drop moves it', async ({
    page,
  }) => {
    await create(page, { status: 'todo', title: 'Pressed' });
    await page.goto(`/collections/${storiesSlug}`);

    const touch = await touchscreen(page);
    const card = (await titles(page, 'Todo').first().boundingBox())!;
    const x = card.x + card.width / 2;
    const y = card.y + card.height / 2;

    await touch('touchStart', x, y);
    await expect(page.locator('.frog-board__overlay')).toBeVisible();
    await touch('touchMove', x + 4, y + 2);

    for (let step = 1; step <= 6; step += 1) {
      await touch('touchMove', x + ((380 - x) * step) / 6, y);
    }

    await expect
      .poll(async () => {
        const doing = (await column(page, 'Doing').boundingBox())!;

        return Math.abs(doing.x + doing.width / 2 - 195);
      })
      .toBeLessThan(8);

    await touch('touchMove', 200, y);
    await touch('touchMove', 195, y + 40);
    await touch('touchEnd', 195, y + 40);

    await expect(titles(page, 'Doing')).toHaveText(['Pressed']);
  });

  test('a tap opens the record over the whole screen', async ({ page }) => {
    await create(page, { status: 'todo', title: 'Tapped' });
    await page.goto(`/collections/${storiesSlug}`);
    await titles(page, 'Todo').first().tap();

    const panel = page.locator('.fb-record-panel');

    await expect(panel).toBeVisible();
    expect((await panel.boundingBox())!.width).toBeGreaterThanOrEqual(388);
  });
});

async function holdColumn(page: Page, status: string) {
  let release = () => {};

  let ask = () => {};

  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });

  const asked = new Promise<void>((resolve) => {
    ask = resolve;
  });

  let held = false;

  await page.route(`**/api/${storiesSlug}`, async (route) => {
    const query = decodeURIComponent(route.request().postData() ?? '');

    if (held || !query.includes(`[equals]=${status}`) || !query.includes('limit=5')) {
      return route.fallback();
    }

    held = true;

    const response = await route.fetch();

    ask();
    await gate;
    await route.fulfill({ response });
  });

  return { asked, release };
}

const storedTitles = async (page: Page, status: string) =>
  (await stored(page)).filter((story) => story.status === status).map(({ title }) => title);

test('a card held over a column while its cards arrive lands where the gap shows', async ({
  page,
}) => {
  for (const title of ['A', 'B', 'C']) await create(page, { status: 'done', title });

  await create(page, { status: 'todo', title: 'Mover' });

  const done = await holdColumn(page, 'done');

  await page.goto(`/collections/${storiesSlug}`);
  await done.asked;
  await expect(column(page, 'Done').locator('.frog-board__skeleton').first()).toBeVisible();
  await hold(page, titles(page, 'Todo').first());

  const box = (await column(page, 'Done').boundingBox())!;

  await page.mouse.move(box.x + box.width / 2, box.y + 150, { steps: 12 });
  done.release();
  await expect(titles(page, 'Done')).toHaveText(['A', 'B', 'C']);

  const second = (await titles(page, 'Done').nth(1).boundingBox())!;

  await page.mouse.move(box.x + box.width / 2, second.y + 2, { steps: 4 });
  await page.mouse.up();
  await expect(titles(page, 'Done')).toHaveCount(4);

  const shown = await titles(page, 'Done').allTextContents();

  await expect.poll(() => storedTitles(page, 'done')).toEqual(shown);
  await page.reload();
  await expect(titles(page, 'Done')).toHaveText(shown);
});

test('two cards dropped on a column that is still loading keep the order they were dropped in', async ({
  page,
}) => {
  for (const title of ['A', 'B']) await create(page, { status: 'done', title });

  for (const title of ['One', 'Two']) await create(page, { status: 'todo', title });

  const saves = holdSaves(page);

  await saves.ready;

  const done = await holdColumn(page, 'done');

  await page.goto(`/collections/${storiesSlug}`);
  await done.asked;
  await drag(page, titles(page, 'Todo').first(), column(page, 'Done'), 'middle');
  await expect(titles(page, 'Done')).toHaveText(['One']);
  await hold(page, titles(page, 'Todo').first());

  const one = (await titles(page, 'Done').first().boundingBox())!;

  await page.mouse.move(one.x + one.width / 2, one.y + 90, { steps: 12 });
  await page.mouse.up();
  await expect(titles(page, 'Done')).toHaveText(['One', 'Two']);

  saves.release();
  await expect.poll(() => storedTitles(page, 'done')).toEqual(['One', 'Two', 'A', 'B']);
  done.release();
  await expect(titles(page, 'Done')).toHaveText(['One', 'Two', 'A', 'B']);
  await page.reload();
  await expect(titles(page, 'Done')).toHaveText(['One', 'Two', 'A', 'B']);
});
