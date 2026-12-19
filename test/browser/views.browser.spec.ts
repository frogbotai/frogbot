import { expect, type Page, test } from '@playwright/test';

import { prepareView } from './__helpers/viewShots';
import { timezoneId, todayDate } from './fixtures/crm/shared';

test.use({ timezoneId });

const views = [
  { name: 'list', path: '/collections/tasks' },
  { name: 'board', path: '/collections/tasks/board' },
  { name: 'calendar', path: `/collections/tasks/calendar?date=${todayDate}` },
];

const tabs = (page: Page) => page.getByRole('navigation', { name: 'Collection views' });

async function frameBoxes(page: Page) {
  await page.locator('main.collection-view .list-controls').waitFor();

  const box = async (selector: string) => {
    const found = await page.locator(selector).first().boundingBox();

    return (
      found && { height: Math.round(found.height), x: Math.round(found.x), y: Math.round(found.y) }
    );
  };

  return {
    controls: await box('main.collection-view .list-controls'),
    search: await box('main.collection-view .list-controls__search-row'),
    tabs: await box('main.collection-view .fb-view-tabs'),
    title: await box('.app-header .fb-view-title'),
  };
}

async function resetPreferences(page: Page) {
  for (const key of [
    'frogbot:collection-view:tasks',
    'collection-tasks',
    'collection-tasks-view-list',
    'collection-tasks-view-board',
    'collection-tasks-view-calendar',
  ]) {
    await page.request.delete(`/api/payload-preferences/${key}`);
  }
}

test.beforeEach(async ({ page }) => {
  await prepareView(page);
  await resetPreferences(page);
});

test.afterEach(async ({ page }) => {
  await resetPreferences(page);
});

test('renders list, board and calendar in one frame with the same header and toolbar', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });

  const boxes = [];

  for (const view of views) {
    await page.goto(view.path);

    await expect(page.locator('main.collection-view')).toHaveCount(1);
    await expect(page.locator('main.collection-view')).toHaveClass(
      new RegExp(`collection-view--${view.name}`),
    );
    await expect(page.locator('.layout-toggle')).toHaveCount(0);
    await expect(page.locator('.default-list-view-tabs')).toHaveCount(0);
    await expect(page.locator('.view-controls')).toHaveCount(1);
    await expect(page.locator('#create-new-doc')).toBeVisible();

    boxes.push(await frameBoxes(page));
  }

  expect(boxes[1]).toEqual(boxes[0]);
  expect(boxes[2]).toEqual(boxes[0]);
});

test('shows one tab per view with its icon, and marks the open one', async ({ page }) => {
  await page.goto('/collections/tasks/board');

  const links = tabs(page).getByRole('link');

  await expect(links).toHaveText(['List', 'Board', 'Calendar', 'Trash']);
  await expect(tabs(page).getByRole('link', { name: 'Board' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(tabs(page).locator('[aria-current="page"]')).toHaveCount(1);

  for (const link of await links.all()) await expect(link.locator('svg')).toHaveCount(1);
});

test('links each tab to its route without a view param, and remembers the last tab', async ({
  page,
}) => {
  await page.goto('/collections/tasks?where[title][like]=Quill');

  await expect(tabs(page).getByRole('link', { name: 'Board' })).toHaveAttribute(
    'href',
    /\/collections\/tasks\/board$/,
  );

  await tabs(page).getByRole('link', { name: 'Board' }).click();
  await page.waitForURL(/\/collections\/tasks\/board(\?|$)/);
  await page.locator('.collection-board').waitFor();

  await page.goto('/collections/tasks');
  await page.waitForURL(/\/collections\/tasks\/board(\?|$)/);

  await tabs(page).getByRole('link', { name: 'List' }).click();
  await page.waitForURL(/\/collections\/tasks(\?|$)/);
  await page.goto('/collections/tasks');

  await expect(page.locator('main.collection-view--list')).toBeVisible();
});

test('puts the tabs that do not fit into a More menu, and keeps the chosen one in the row', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/collections/tasks');

  const row = tabs(page).locator('.fb-view-tabs__row');
  const more = tabs(page).getByRole('button', { name: /more views$/ });

  await expect(tabs(page).getByRole('link')).toHaveText(['List', 'Board', 'Calendar', 'Trash']);
  await expect(more).toHaveCount(0);
  expect(await row.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);

  const narrow = await page.addStyleTag({ content: '.fb-view-tabs { max-width: 200px; }' });

  await expect(tabs(page).getByRole('link')).toHaveText(['List']);
  await expect(more).toHaveText('3 more');
  expect(await row.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);

  await more.click();
  await expect(page.getByRole('menuitem')).toHaveText(['Board', 'Calendar', 'Trash']);
  await page.getByRole('menuitem', { name: 'Calendar' }).click();
  await page.waitForURL(/\/collections\/tasks\/calendar/);

  await expect(tabs(page).getByRole('link', { name: 'Calendar' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(tabs(page).getByRole('link')).toHaveText(['Calendar']);

  await narrow.evaluate((element) => element.parentNode?.removeChild(element));
  await expect(tabs(page).getByRole('link')).toHaveText(['List', 'Board', 'Calendar', 'Trash']);
  await expect(more).toHaveCount(0);
});

test('keeps the focused tab ring inside the row, and tabs too wide for the window off the page width', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/collections/tasks');

  const list = tabs(page).getByRole('link', { name: 'List' });

  await list.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(list).toBeFocused();

  const ring = await list.evaluate((tab) => {
    const style = getComputedStyle(tab);
    const grow = parseFloat(style.outlineOffset) + parseFloat(style.outlineWidth);
    const box = tab.getBoundingClientRect();
    const row = tab.closest('.fb-view-tabs__row')!.getBoundingClientRect();

    return {
      inside:
        box.top - grow >= row.top &&
        box.bottom + grow <= row.bottom &&
        box.left - grow >= row.left &&
        box.right + grow <= row.right,
      visible: style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0,
    };
  });

  expect(ring).toEqual({ inside: true, visible: true });

  await page.addStyleTag({ content: '.fb-view-tabs__measure { padding-inline: 40rem; }' });

  await expect
    .poll(() =>
      page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      ),
    )
    .toBe(true);
});

test('names the create button after the record and opens the panel to create one', async ({
  page,
}) => {
  await page.goto('/collections/contacts');
  await expect(page.locator('#create-new-doc')).toHaveText('New contact');

  await page.goto('/collections/tasks/board');

  const create = page.locator('#create-new-doc');

  await expect(create).toHaveText('New task');
  await expect(create).toHaveAttribute('title', 'New task');
  await create.click();
  await expect(page.locator('.fb-record-panel')).toBeVisible();
  await expect(page).toHaveURL(/\/collections\/tasks\/board(\?|$)/);
});

test('turns the tabs into one menu on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/collections/tasks/board');

  await expect(tabs(page).getByRole('link')).toHaveCount(0);

  await tabs(page).getByRole('button').first().click();

  const items = page.getByRole('menuitem');

  await expect(items).toHaveText(['List', 'Board', 'Calendar', 'Trash']);
  await items.filter({ hasText: 'Calendar' }).click();
  await page.waitForURL(/\/collections\/tasks\/calendar/);
});

test("saves each view's columns and filters per user, and resets them to the config", async ({
  page,
}) => {
  const columns = encodeURIComponent(JSON.stringify(['title', 'status']));

  await page.goto(`/collections/tasks?columns=${columns}`);
  await expect(page.locator('#heading-priority')).toHaveCount(0);

  await page.goto('/collections/tasks/board?where[priority][equals]=high');
  await page.locator('.collection-board').waitFor();

  await page.goto('/collections/tasks');
  await expect(page.locator('#heading-status')).toBeVisible();
  await expect(page.locator('#heading-priority')).toHaveCount(0);
  expect(new URL(page.url()).searchParams.get('where')).toBeNull();

  await page.goto('/collections/tasks/board');
  await expect(page.locator('#toggle-list-filters')).toHaveClass(/btn--selected|selected/);
  await expect(page.locator('.collection-board')).not.toContainText('Low');

  await page.goto('/collections/tasks');
  await page.locator('.list-controls').getByRole('button', { name: 'More options' }).click();
  await page.getByRole('menuitem', { name: 'Reset to default' }).click();

  await expect(page.locator('#heading-priority')).toBeVisible();

  await page.goto('/collections/tasks');
  await expect(page.locator('#heading-priority')).toBeVisible();
});

test('says filters hide everything on every view, and keeps the board and calendar under it', async ({
  page,
}) => {
  const nothing = 'where[title][equals]=No%20such%20task';
  const filtered = page.getByRole('status').filter({ hasText: 'No tasks match' });

  await page.goto(`/collections/tasks?${nothing}`);
  await expect(filtered.getByRole('button', { name: 'Clear filters' })).toBeVisible();
  await expect(page.locator('.fb-list-grid thead th#heading-title')).toBeVisible();

  await page.goto(`/collections/tasks/board?${nothing}`);
  await expect(filtered.getByRole('button', { name: 'Clear filters' })).toBeVisible();
  await expect(page.locator('.frog-board__column').first()).toBeVisible();

  await page.goto(`/collections/tasks/calendar?date=${todayDate}&${nothing}`);
  await expect(filtered.getByRole('button', { name: 'Clear filters' })).toBeVisible();
  await expect(page.locator('.frog-calendar')).toBeVisible();
});

const card = (page: Page, title: string) =>
  page.locator('.frog-board__card').filter({ has: page.getByText(title, { exact: true }) });

test('shows done records in the shared done style on the board, list and calendar', async ({
  page,
}) => {
  await page.goto('/collections/tasks/board');

  const done = card(page, 'Completed while todo');

  await expect(done).toHaveClass(/fb-record--done/);
  await expect(done.getByRole('button', { name: 'Completed' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(card(page, 'Prepare the wholesale portal demo')).not.toHaveClass(/fb-record--done/);

  await page.goto('/collections/tasks?sort=title&limit=100');

  const row = page.locator('tbody tr').filter({ hasText: 'Completed while todo' });

  await expect(row).toHaveAttribute('data-done', '');
  await expect(row.locator('td.cell--linked a')).not.toHaveCSS(
    'text-decoration-line',
    'line-through',
  );
  await expect(
    page.locator('tbody tr').filter({ hasText: 'Prepare the wholesale portal demo' }),
  ).not.toHaveAttribute('data-done', '');

  await page.goto(`/collections/tasks/calendar?date=${todayDate}&mode=month`);

  await expect(
    page.locator('.fb-record--done').filter({ hasText: 'Completed while todo' }),
  ).toBeVisible();
});

test("toggles done from a board card's check circle with an ordinary update", async ({ page }) => {
  await page.goto('/collections/tasks/board');

  const target = card(page, 'Prepare the wholesale portal demo');
  const check = target.getByRole('button', { name: 'Mark complete' });

  await check.click();
  await expect(target).toHaveClass(/fb-record--done/);
  await expect(target.getByRole('button', { name: 'Completed' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.locator('.fb-record-panel')).toHaveCount(0);

  await page.reload();
  await expect(card(page, 'Prepare the wholesale portal demo')).toHaveClass(/fb-record--done/);

  await card(page, 'Prepare the wholesale portal demo')
    .getByRole('button', { name: 'Completed' })
    .click();

  await expect(card(page, 'Prepare the wholesale portal demo')).not.toHaveClass(/fb-record--done/);
});

test('marks the record open in the panel as selected, and clears it on close', async ({ page }) => {
  await page.goto('/collections/tasks/board');

  const target = card(page, 'Draft the Tidewater proposal');

  await target.getByText('Draft the Tidewater proposal', { exact: true }).click();
  await expect(target).toHaveClass(/fb-record--selected/);
  await expect(page.locator('.fb-record--selected')).toHaveCount(1);

  await page.keyboard.press('Escape');
  await expect(target).not.toHaveClass(/fb-record--selected/);

  await page.goto(`/collections/tasks/calendar?date=${todayDate}&mode=month`);

  const event = page.locator('.fb-record').filter({ hasText: 'Draft the Tidewater proposal' });

  await event.click();
  await expect(event).toHaveClass(/fb-record--selected/);

  await page.keyboard.press('Escape');
  await expect(event).not.toHaveClass(/fb-record--selected/);
});

test('the board still renders with a filter on a field that does not exist', async ({ page }) => {
  const response = await page.goto('/collections/tasks/board?where[nonexistentField][equals]=x');

  expect(response?.status()).toBeLessThan(500);
  await expect(page.locator('main.collection-view')).toBeVisible();
});

test('a broken filter opened once does not lock the user out of the plain board', async ({
  page,
}) => {
  await page.goto('/collections/tasks/board?where[nonexistentField][equals]=x');
  const response = await page.goto('/collections/tasks/board');

  expect(response?.status()).toBeLessThan(500);
  await expect(page.locator('main.collection-view')).toBeVisible();
});

test('a done row keeps the done style when the done column is hidden', async ({ page }) => {
  const columns = encodeURIComponent(JSON.stringify(['title', 'status']));
  await page.goto(`/collections/tasks?sort=title&limit=100&columns=${columns}`);

  const row = page.locator('tbody tr').filter({ hasText: 'Completed while todo' });

  await expect(row).toHaveAttribute('data-done', '');
  await expect(
    page.locator('tbody tr').filter({ hasText: 'Prepare the wholesale portal demo' }),
  ).not.toHaveAttribute('data-done', '');
});
