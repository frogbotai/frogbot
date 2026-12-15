import { expect, type Locator, type Page, test } from '@playwright/test';

import { filesSlug, slots, tasksSlug } from './fixtures/header-slots/shared';

test.use({ viewport: { width: 1600, height: 1000 } });

const slot = (page: Page, name: string) => page.locator(`[data-slot="${name}"]`);
const viewTitle = (page: Page) => page.locator('.app-header .step-nav h1.fb-view-title');
const stepNav = (page: Page) => page.locator('.app-header__step-nav');

const box = (locator: Locator) =>
  locator.evaluate((element) => {
    const { bottom, height, top } = element.getBoundingClientRect();

    return { bottom, middle: top + height / 2, top };
  });

async function createTask(page: Page, title: string) {
  const response = await page.request.post(`/api/${tasksSlug}`, { data: { title } });

  expect(response.ok(), await response.text()).toBe(true);

  return (await response.json()).doc.id as number;
}

async function expectIn(page: Page, name: string, container: string) {
  await expect(slot(page, name), name).toHaveCount(1);
  await expect(slot(page, name), name).toBeVisible();
  await expect(page.locator(container).locator(`[data-slot="${name}"]`), name).toHaveCount(1);
}

async function expectShell(page: Page) {
  await expectIn(page, slots.rootHeader, 'body');

  expect((await box(slot(page, slots.rootHeader))).bottom).toBeLessThanOrEqual(
    (await box(page.locator('.app-header'))).top + 1,
  );
  await expect(page.locator('.app-header .app-header__localizer')).toBeVisible();
  await expectIn(page, slots.rootActions, '.app-header__actions');
  await expectIn(page, slots.beforeNav, '.fb-nav-shell');
  await expectIn(page, slots.afterNav, '.fb-nav-shell');
  await expect(page.locator('h1')).toHaveCount(1);
}

async function expectTitleRow(page: Page, title: string, actions: string[]) {
  await expect(viewTitle(page)).toHaveText(title);
  await expect(stepNav(page)).toHaveText(title);
  await expect(viewTitle(page).locator('svg')).toHaveCount(0);
  await expect(viewTitle(page)).toHaveCSS('font-size', '24px');
  await expect(viewTitle(page)).toHaveCSS('line-height', '32px');
  await expect(viewTitle(page)).toHaveCSS('font-weight', '600');
  await expect(viewTitle(page)).toHaveCSS('letter-spacing', '-0.48px');

  const titleBox = await box(viewTitle(page));

  for (const name of actions) {
    await expectIn(page, name, '.app-header__actions');
    expect(Math.abs((await box(slot(page, name))).middle - titleBox.middle), name).toBeLessThan(4);
  }
}

test.afterEach(async ({ page }) => {
  await page.request.delete(`/api/${tasksSlug}?where[id][exists]=true`);
});

test('the list root keeps every slot, with the title alone in the header row', async ({ page }) => {
  await createTask(page, 'Write the header');
  await page.goto(`/collections/${tasksSlug}`);

  await expectShell(page);
  await expectTitleRow(page, 'Tasks', [slots.rootActions, slots.listActions]);
  await expectIn(page, slots.description, '.list-header__after-header-content');
  await expectIn(page, slots.beforeView, 'main.collection-view');
  await expectIn(page, slots.toolbar, 'main.collection-view .view-controls');
  await expectIn(page, slots.createButton, 'main.collection-view .view-controls');
  await expectIn(page, slots.beforeTable, 'main.collection-view');
  await expectIn(page, slots.afterTable, 'main.collection-view');
  await expectIn(page, slots.afterView, 'main.collection-view');
  await expect(slot(page, slots.noResults)).toHaveCount(0);

  await page.locator('main.collection-view .list-controls__popup button').first().click();
  await expectIn(page, slots.menuItem, '.popup__content');
  await page.keyboard.press('Escape');

  await expect(page).toHaveTitle(/^Tasks /);
});

test('selecting rows swaps the toolbar for the bulk actions in place', async ({ page }) => {
  for (const title of ['Write the header', 'Ship the header', 'Test the header']) {
    await createTask(page, title);
  }

  await page.goto(`/collections/${tasksSlug}`);

  const checks = page.locator('main.collection-view tbody tr input[type="checkbox"]');
  const toolbar = page.locator('main.collection-view .list-controls__search-row');
  const tabs = page.locator('main.collection-view .collection-view__tabs-row');
  const selection = toolbar.locator('.list-selection');
  const search = toolbar.locator('.list-controls__left');
  const layout = async () => ({
    check: await checks.first().boundingBox(),
    tabs: await tabs.boundingBox(),
    toolbar: await toolbar.boundingBox(),
  });

  await expect(checks).toHaveCount(3);
  await expect(search).toBeVisible();
  const before = await layout();

  await checks.nth(0).check();
  await expect(selection).toBeVisible();
  await expect(search).toBeHidden();
  expect(await layout()).toEqual(before);

  await checks.nth(1).check();
  await checks.nth(2).check();
  await expect(selection.locator('.list-selection__count')).toContainText('3');
  await expect(page.locator('.list-header .list-selection')).toHaveCount(0);
  expect(await layout()).toEqual(before);

  const more = toolbar.locator('.list-controls__popup button').first();
  const moreBox = await more.boundingBox();
  const selectionBox = await selection.boundingBox();

  expect(moreBox && selectionBox && selectionBox.x + selectionBox.width).toBeLessThanOrEqual(
    moreBox?.x ?? 0,
  );

  await more.click();
  await expectIn(page, slots.menuItem, '.popup__content');
  await page.keyboard.press('Escape');

  for (const index of [0, 1, 2]) await checks.nth(index).uncheck();

  await expect(selection).toHaveCount(0);
  await expect(search).toBeVisible();
  expect(await layout()).toEqual(before);
});

test('Esc and Clear selection clear the bulk selection, and the count is announced', async ({
  page,
}) => {
  for (const title of ['Write the header', 'Ship the header', 'Test the header']) {
    await createTask(page, title);
  }

  await page.goto(`/collections/${tasksSlug}`);

  const checks = page.locator('main.collection-view tbody tr input[type="checkbox"]');
  const bar = (count: number) => page.getByRole('toolbar', { name: `${count} selected` });
  const live = page.locator('main.collection-view [aria-live="polite"].fb-view-state__live');
  const toolbar = page.locator('main.collection-view .list-controls__search-row');

  await expect(checks).toHaveCount(3);
  await checks.nth(0).check();
  await checks.nth(1).check();
  await expect(bar(2)).toBeVisible();
  await expect(live.filter({ hasText: '2 selected' })).toHaveCount(1);

  await toolbar.locator('.list-controls__popup button').first().click();
  await expect(page.locator('.popup__content')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.popup__content')).toHaveCount(0);
  await expect(bar(2)).toBeVisible();

  await checks.nth(1).focus();
  await page.keyboard.press('Escape');
  await expect(bar(2)).toHaveCount(0);
  await expect(checks.nth(0)).not.toBeChecked();
  await expect(checks.nth(1)).not.toBeChecked();
  await expect(live.filter({ hasText: '0 selected' })).toHaveCount(1);
  await expect(toolbar.locator('.list-controls__left')).toBeVisible();

  await checks.nth(2).check();
  await expect(bar(1)).toBeVisible();
  await bar(1).getByRole('button', { name: 'Clear selection' }).click();
  await expect(bar(1)).toHaveCount(0);
  await expect(checks.nth(2)).not.toBeChecked();
});

test('on a phone, bulk actions that do not fit move into More actions', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });

  for (const title of ['Write the header', 'Ship the header', 'Test the header']) {
    await createTask(page, title);
  }

  await page.goto(`/collections/${tasksSlug}`);

  const checks = page.locator('main.collection-view tbody tr input[type="checkbox"]');

  await expect(checks).toHaveCount(3);
  await checks.nth(0).check();
  await checks.nth(1).check();

  const bar = page.getByRole('toolbar', { name: '2 selected' });

  await expect(bar).toBeVisible();

  const barBox = await bar.boundingBox();

  expect(barBox).not.toBeNull();
  expect((barBox?.x ?? 0) + (barBox?.width ?? 0)).toBeLessThanOrEqual(375);

  for (const button of await bar.locator('button:visible').all()) {
    const { button: rect, clip } = await button.evaluate((element) => {
      const { left, right } = element.getBoundingClientRect();
      const container = element.closest('.list-selection') ?? element.closest('[role="toolbar"]');
      const bounds = container?.getBoundingClientRect();

      return {
        button: { left, right },
        clip: { left: bounds?.left ?? 0, right: bounds?.right ?? 0 },
      };
    });

    const name = (await button.getAttribute('aria-label')) ?? (await button.innerText());

    expect(rect.left, name).toBeGreaterThanOrEqual(clip.left - 1);
    expect(rect.right, name).toBeLessThanOrEqual(clip.right + 1);
  }

  await expect(bar.getByRole('button', { name: 'Clear selection' })).toBeVisible();
  await expect(bar.getByRole('button', { name: 'Delete' })).toBeHidden();

  await bar.getByRole('button', { name: 'More actions' }).click();

  const menu = page.locator('.popup__content');

  await expect(menu.getByRole('button', { name: 'Delete' })).toBeVisible();
  await menu.getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText('Confirm deletion')).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(bar).toBeVisible();
});

test('the list root shows its NoResults slot when nothing matches', async ({ page }) => {
  await page.goto(`/collections/${tasksSlug}?where[title][equals]=nothing-matches`);

  await expectTitleRow(page, 'Tasks', [slots.listActions]);
  await expectIn(page, slots.noResults, 'main.collection-view');
});

test("the board root shows the board's actions beside the title", async ({ page }) => {
  await createTask(page, 'Write the header');
  await page.goto(`/collections/${tasksSlug}/board`);

  await expectShell(page);
  await expectTitleRow(page, 'Tasks', [slots.rootActions, slots.boardActions]);
  await expect(slot(page, slots.listActions)).toHaveCount(0);
  await expectIn(page, slots.description, '.list-header__after-header-content');
});

test('trash and a record keep their breadcrumbs and slots', async ({ page }) => {
  const id = await createTask(page, 'Write the header');

  await page.goto(`/collections/${tasksSlug}/trash`);
  await expectShell(page);
  await expect(stepNav(page)).toHaveText('Dashboard/Tasks/Trash');
  await expect(page.locator('main .list-header__title-and-actions h1')).toHaveText('Tasks');

  await page.goto(`/collections/${tasksSlug}/${id}`);
  await expectShell(page);
  await expect(stepNav(page)).toHaveText('Dashboard/Tasks/Write the header');
  await expectIn(page, slots.editActions, '.app-header__actions');
});

test('Bulk upload sits at the end of the tabs row', async ({ page }) => {
  await page.goto(`/collections/${filesSlug}`);

  await expect(viewTitle(page)).toHaveText('Files');
  await expect(
    page
      .locator('.list-header__after-header-content .collection-view__tabs-actions')
      .getByRole('button', { name: 'Bulk upload' }),
  ).toBeVisible();
});

test('the account menu keeps its slots', async ({ page }) => {
  await page.goto(`/collections/${tasksSlug}`);
  await page.getByRole('button', { name: 'Account' }).click();

  await expectIn(page, slots.beforeAccountMenu, '.fb-account-menu');
  await expectIn(page, slots.afterAccountMenu, '.fb-account-menu');
});

test('the header row stays 56px tall with the title in it', async ({ page }) => {
  await page.goto(`/collections/${tasksSlug}`);
  await expect(viewTitle(page)).toHaveText('Tasks');

  expect(Math.round((await page.locator('.app-header').boundingBox())!.height)).toBe(56);
});

test('the header keeps the title, and the page one h1, while a record is open', async ({
  page,
}) => {
  const id = await createTask(page, 'Write the header');

  await page.goto(`/collections/${tasksSlug}?record=${id}`);
  await expect(page.locator('.fb-record-panel-title__input')).toHaveValue('Write the header');
  await expect(stepNav(page)).toHaveText('Tasks');
  await expect(viewTitle(page)).toHaveText('Tasks');

  await expect(page.locator('h1')).toHaveCount(1);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('a long title truncates before the actions leave its row', async ({ page }) => {
    await page.goto(`/collections/${tasksSlug}`);
    await expect(viewTitle(page)).toHaveText('Tasks');

    await viewTitle(page).evaluate((h1) => {
      h1.textContent = 'Quarterly engineering roadmap planning tasks for every team';
    });

    const titleBox = await box(viewTitle(page));
    const actions = await page.locator('.app-header__actions').evaluate((element) => {
      const { left, top } = element.getBoundingClientRect();
      const root = document.documentElement;

      return { left, overflow: root.scrollWidth - root.clientWidth, top };
    });

    expect(actions.overflow).toBeLessThanOrEqual(0);
    expect(actions.top).toBeLessThan(titleBox.bottom);
    expect(
      await viewTitle(page).evaluate((h1) => h1.getBoundingClientRect().right),
    ).toBeLessThanOrEqual(actions.left + 1);
  });
});
