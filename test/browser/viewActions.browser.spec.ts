import { expect, type Locator, type Page, test } from '@playwright/test';

import { forgetViewSetup } from './__helpers/viewSetup';
import { storiesSlug, tasksSlug, timesheetsSlug } from './fixtures/question/shared';

let consoleErrors: string[];

test.beforeEach(async ({ page }) => {
  consoleErrors = [];
  await page.route('**/favicon.ico', (route) => route.fulfill({ status: 204 }));

  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });

  page.on('pageerror', (error) => consoleErrors.push(error.message));
});

test.afterEach(() => {
  expect(consoleErrors).toEqual([]);
});

const phone = { width: 390, height: 844 };

async function precedes(first: Locator, second: Locator) {
  const other = await second.elementHandle();

  return first.evaluate(
    (element, node) =>
      Boolean(node && element.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING),
    other,
  );
}

for (const { name, path, label } of [
  { name: 'a non-default board', path: `/collections/${tasksSlug}/board`, label: 'Board action' },
  { name: 'a default board', path: `/collections/${timesheetsSlug}`, label: 'Timesheet action' },
  { name: 'a default list', path: `/collections/${tasksSlug}`, label: 'List action' },
]) {
  test(`renders actions in the page header on ${name}`, async ({ page }) => {
    await page.goto(path);

    await expect(page.locator('.app-header').getByRole('button', { name: label })).toBeVisible();
    await expect(page.getByRole('button', { name: label })).toHaveCount(1);
    await expect(page.locator('.collection-view__actions')).toHaveCount(0);
  });
}

test.describe('list toolbar', () => {
  let id: number | string;

  test.beforeEach(async ({ page }) => {
    const response = await page.request.post(`/api/${tasksSlug}`, {
      data: { title: 'Toolbar task' },
    });

    expect(response.ok()).toBe(true);
    id = ((await response.json()) as { doc: { id: number | string } }).doc.id;
  });

  test.afterEach(async ({ page }) => {
    await page.request.delete(`/api/${tasksSlug}/${id}`);
  });

  test('renders before Filters in the list controls', async ({ page }) => {
    await page.goto(`/collections/${tasksSlug}`);

    const tool = page.locator('.list-controls__actions').getByRole('button', { name: 'List tool' });

    await expect(tool).toBeVisible();
    expect(await precedes(tool, page.locator('#toggle-list-filters'))).toBe(true);
  });

  test('joins the row of control buttons on a phone, before Filters', async ({ page }) => {
    await page.setViewportSize(phone);
    await page.goto(`/collections/${tasksSlug}`);

    const tool = page
      .locator('.list-controls__actions > .view-controls__toolbar')
      .getByRole('button', { name: 'List tool' });

    const filters = page.locator('#toggle-list-filters');

    await expect(tool).toBeVisible();
    await expect(page.getByRole('button', { name: 'List tool' })).toHaveCount(1);
    expect((await tool.boundingBox())!.x).toBeLessThan((await filters.boundingBox())!.x);
  });
});

test('keeps the URL filters on a default board', async ({ page }) => {
  await page.goto(`/collections/${timesheetsSlug}?where[title][equals]=Probe`);
  await forgetViewSetup(page, timesheetsSlug, 'board');

  const toggle = page.locator('#toggle-list-filters');
  await expect(toggle.locator('.btn__label')).toHaveAttribute('data-count', '1');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect
    .poll(() =>
      page
        .locator('#list-controls-where input')
        .evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).value)),
    )
    .toContain('Probe');
});

test('renders the board toolbar before Filters', async ({ page }) => {
  await page.goto(`/collections/${tasksSlug}/board`);

  const tool = page.locator('.list-controls__actions').getByRole('button', { name: 'Board tool' });

  await expect(tool).toBeVisible();
  expect(await precedes(tool, page.locator('#toggle-list-filters'))).toBe(true);
  await expect(page.locator('.collection-view__toolbar')).toHaveCount(0);
});

test('puts the board toolbar in the row of control buttons on a phone', async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto(`/collections/${tasksSlug}/board`);

  const tool = page
    .locator('.list-controls__actions > .view-controls__toolbar')
    .getByRole('button', { name: 'Board tool' });

  await expect(tool).toBeVisible();
  await expect(page.getByRole('button', { name: 'Board tool' })).toHaveCount(1);
  expect((await tool.boundingBox())!.x).toBeLessThan(
    (await page.locator('#toggle-list-filters').boundingBox())!.x,
  );
});

test.describe('task document page', () => {
  let id: number | string;

  test.beforeEach(async ({ page }) => {
    const response = await page.request.post(`/api/${tasksSlug}`, {
      data: { title: 'Description task' },
    });

    expect(response.ok()).toBe(true);
    id = ((await response.json()) as { doc: { id: number | string } }).doc.id;
  });

  test.afterEach(async ({ page }) => {
    await page.request.delete(`/api/${tasksSlug}/${id}`);
  });

  test('shows the collection description without the view tabs', async ({ page }) => {
    await page.goto(`/collections/${tasksSlug}/${id}`);

    await expect(page.getByText('Tasks for the team.')).toHaveCount(1);
    await expect(page.getByText('Tasks for the team.')).toBeVisible();
    await expect(page.locator('.fb-view-tabs')).toHaveCount(0);
  });

  test('shows a tab whose condition reads req.frogbot and hides the one it rules out', async ({
    page,
  }) => {
    await page.goto(`/collections/${tasksSlug}/${id}`);

    await expect(page.locator('.doc-tabs').getByText('Notes')).toBeVisible();
    await expect(page.locator('.doc-tabs').getByText('Hidden')).toHaveCount(0);
  });
});

test('keeps the view tabs and description on the board view', async ({ page }) => {
  await page.goto(`/collections/${tasksSlug}/board`);

  await expect(page.locator('.fb-view-tabs')).toBeVisible();
  await expect(page.getByText('Tasks for the team.')).toHaveCount(1);
});

test('renders the root header and dashboard slots', async ({ page }) => {
  await page.goto('/');

  await expect(page.getByTestId('root-header-slot')).toBeAttached();
  await expect(page.getByText('Before the dashboard')).toBeVisible();
  await expect(page.getByText('After the dashboard')).toBeVisible();
});

test.describe('view tabs', () => {
  const tabs = (page: Page) => page.getByRole('navigation', { name: 'Collection views' });

  test.beforeEach(async ({ page }) => {
    await page.request.delete(`/api/payload-preferences/frogbot:collection-view:${tasksSlug}`);
  });

  test('hovering a tab draws a light underline, and choosing it turns it dark with no shift', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`/collections/${tasksSlug}`);

    const board = tabs(page).getByRole('link', { name: 'Board' });
    const before = await board.boundingBox();
    const colors = await page.evaluate(() => {
      const probe = document.createElement('span');

      document.body.append(probe);
      probe.style.color = 'var(--color-border)';
      const border = getComputedStyle(probe).color;

      probe.style.color = 'var(--color-text)';
      const text = getComputedStyle(probe).color;

      probe.remove();

      return { border, text };
    });

    await expect(board).toHaveCSS('box-shadow', 'none');
    await board.hover();
    await expect(board).toHaveCSS('box-shadow', `${colors.border} 0px -2px 0px 0px inset`);
    expect(await board.boundingBox()).toEqual(before);

    await board.click();
    await page.waitForURL(/\/board(\?|$)/);

    const active = tabs(page).getByRole('link', { name: 'Board' });

    await expect(active).toHaveAttribute('aria-current', 'page');
    await expect(active).toHaveCSS('box-shadow', `${colors.text} 0px -2px 0px 0px inset`);
    expect((await active.boundingBox())?.height).toBe(before?.height);
  });

  test("the active tab's menu holds Reset to default, and each tab takes keyboard focus", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`/collections/${tasksSlug}`);

    await tabs(page).getByRole('link', { name: 'List' }).hover();
    await tabs(page).getByRole('button', { name: 'View menu' }).click();
    await expect(page.getByRole('menuitem', { name: 'Reset to default' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menuitem', { name: 'Reset to default' })).toBeHidden();
    await expect(tabs(page).getByRole('button', { name: 'View menu' })).toBeFocused();

    await tabs(page).getByRole('link', { name: 'List' }).focus();
    await page.keyboard.press('Tab');
    await expect(tabs(page).getByRole('button', { name: 'View menu' })).toBeFocused();
    await page.keyboard.press('Tab');

    const board = tabs(page).getByRole('link', { name: 'Board' });

    await expect(board).toBeFocused();
    await expect(board).not.toHaveCSS('outline-style', 'none');
  });

  test('Trash sits apart at the right end of the row in a quieter style', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`/collections/${storiesSlug}`);

    const trash = tabs(page).getByRole('link', { name: 'Trash' });
    const board = tabs(page).getByRole('link', { name: 'Board' });

    await expect(trash).toHaveClass(/fb-view-tabs__tab--end/);
    await expect(trash).toHaveCSS('font-size', '13px');
    await expect(trash).toHaveCSS('box-shadow', 'none');

    const [trashBox, boardBox, rowBox] = await Promise.all([
      trash.boundingBox(),
      board.boundingBox(),
      tabs(page).locator('.fb-view-tabs__row').boundingBox(),
    ]);

    expect(trashBox!.x - (boardBox!.x + boardBox!.width)).toBeGreaterThan(200);
    expect(rowBox!.x + rowBox!.width - (trashBox!.x + trashBox!.width)).toBeLessThan(2);

    await trash.click();
    await page.waitForURL(/\/trash(\?|$)/);

    await expect(tabs(page).getByRole('link', { name: 'Trash' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  test('the phone menu lists the views and the view actions, without sideways scroll', async ({
    page,
  }) => {
    await page.setViewportSize(phone);
    await page.goto(`/collections/${storiesSlug}`);
    await tabs(page).getByRole('button', { name: 'Collection views' }).click();
    await expect(page.getByRole('menuitem')).toHaveText(['Board', 'Trash', 'Reset to default']);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
  });
});
