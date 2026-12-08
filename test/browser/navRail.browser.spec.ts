import { expect, type Page, test } from '@playwright/test';

import { setNavPreference, waitForNavSettled } from './__helpers/sidebar';

const tasksPath = '/collections/tasks';
const systemKey = 'frogbot-nav-section:collections-system';
const collectionsKey = 'frogbot-nav-section:collections';

const shell = (page: Page) => page.locator('.fb-nav-shell');
const sidebar = (page: Page) => page.locator('.fb-app-sidebar');
const navLink = (page: Page, name: string) =>
  sidebar(page).getByRole('link', { name, exact: true });

const systemToggle = (page: Page) =>
  sidebar(page).getByRole('button', { name: /^System( · \d+)?$/ });

const setSectionPreference = (page: Page, key: string, collapsed: boolean) =>
  page.request.post(`/api/payload-preferences/${encodeURIComponent(key)}`, {
    data: { value: { collapsed } },
  });

async function open(page: Page, path: string, { sidebarOpen = true } = {}) {
  await setNavPreference(page, sidebarOpen);
  await page.goto(path);
  await waitForNavSettled(page);
  await expect(page.locator('.fb-nav-section__toggle:disabled')).toHaveCount(0);
}

test.beforeEach(async ({ page }) => {
  await page.request.delete(`/api/payload-preferences/${encodeURIComponent(systemKey)}`);

  await page.request.delete(`/api/payload-preferences/${encodeURIComponent(collectionsKey)}`);
});

test.afterAll(async ({ request }) => {
  await request.delete(`/api/payload-preferences/${encodeURIComponent(systemKey)}`);
  await request.delete(`/api/payload-preferences/${encodeURIComponent(collectionsKey)}`);
  await request.post('/api/payload-preferences/nav', { data: { value: { open: true } } });
});

test.describe('collapsed rail (601)', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('keeps every collection icon, highlights Tasks, and hides folded groups', async ({
    page,
  }) => {
    expect((await setSectionPreference(page, systemKey, false)).ok()).toBe(true);
    await open(page, tasksPath, { sidebarOpen: false });

    await expect(shell(page)).toHaveAttribute('data-nav-state', 'desktop-nav-closed');

    for (const name of ['Projects', 'Tasks', 'Files', 'Audit Logs']) {
      await expect(navLink(page, name)).toBeVisible();
      await expect(navLink(page, name).locator('.fb-nav-item__label')).toBeHidden();
    }

    await expect(navLink(page, 'Tasks')).toHaveAttribute('aria-current', 'page');

    const box = await navLink(page, 'Tasks').boundingBox();

    expect(box?.width).toBe(40);
    expect(box?.height).toBe(40);

    await expect(page.locator('.fb-nav-section--rail .fb-nav-section--rail')).toHaveCSS(
      'border-top-width',
      '1px',
    );

    expect((await setSectionPreference(page, systemKey, true)).ok()).toBe(true);
    await page.reload();
    await waitForNavSettled(page);

    await expect(navLink(page, 'Projects')).toBeVisible();
    await expect(navLink(page, 'Audit Logs')).toHaveCount(0);
  });

  test('shows the label beside an icon on hover and navigates without expanding', async ({
    page,
  }) => {
    await open(page, tasksPath, { sidebarOpen: false });

    await navLink(page, 'Projects').hover();

    const tooltip = page.getByRole('tooltip');

    await expect(tooltip).toHaveText('Projects');

    const icon = await navLink(page, 'Projects').boundingBox();
    const bubble = await tooltip.boundingBox();

    expect(bubble!.x).toBeGreaterThan(icon!.x + icon!.width);

    await navLink(page, 'Projects').click();

    await expect(page).toHaveURL(/\/collections\/projects(\?|$)/);
    await expect(shell(page)).toHaveAttribute('data-nav-state', 'desktop-nav-closed');
  });

  test('expands when empty rail space is clicked', async ({ page }) => {
    await open(page, tasksPath, { sidebarOpen: false });

    await page.locator('.fb-app-sidebar__spacer').click();

    await expect(shell(page)).toHaveAttribute('data-nav-state', 'desktop-nav-open');
  });

  test('shows Search as an icon with its shortcut in a tooltip', async ({ page }) => {
    await open(page, tasksPath, { sidebarOpen: false });

    await sidebar(page).getByRole('button', { name: 'Search' }).hover();

    await expect(page.getByRole('tooltip')).toHaveText('Search ⌘K');
  });
});

test.describe('folded Collections section (601)', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('stays folded after a reload on one of its collection pages', async ({ page }) => {
    expect((await setSectionPreference(page, collectionsKey, true)).ok()).toBe(true);
    await open(page, tasksPath);

    await expect(sidebar(page).getByRole('button', { name: /^Collections/ })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
  });

  test('stays folded on the rail', async ({ page }) => {
    expect((await setSectionPreference(page, collectionsKey, true)).ok()).toBe(true);
    await open(page, tasksPath, { sidebarOpen: false });

    await expect(navLink(page, 'Projects')).toHaveCount(0);
  });
});

test.describe('open sidebar (602, 603, 604, 617)', () => {
  test.use({ viewport: { width: 1600, height: 1000 } });

  test('is 240px wide with 32px rows and a 1px gap', async ({ page }) => {
    await open(page, tasksPath);

    await expect
      .poll(() => shell(page).evaluate((el) => el.getBoundingClientRect().width))
      .toBe(240);

    const rows = await page
      .locator(
        '#frogbot-nav-section-collections .fb-nav-item, .fb-app-sidebar__nav > .fb-app-sidebar__item',
      )
      .evaluateAll((items) =>
        items
          .filter((item) => item.getClientRects().length > 0)
          .map((item) => item.getBoundingClientRect()),
      );

    expect(rows.length).toBeGreaterThanOrEqual(4);
    expect(rows.every((row) => row.height === 32)).toBe(true);

    const projects = await navLink(page, 'Projects').boundingBox();
    const tasks = await navLink(page, 'Tasks').boundingBox();

    expect(tasks!.y - (projects!.y + projects!.height)).toBe(1);
  });

  test('changes only the background on hover', async ({ page }) => {
    await open(page, tasksPath);

    const projects = navLink(page, 'Projects');
    const before = await projects.boundingBox();
    const background = await projects.evaluate((el) => getComputedStyle(el).backgroundColor);

    await projects.hover();

    await expect
      .poll(() => projects.evaluate((el) => getComputedStyle(el).backgroundColor))
      .not.toBe(background);
    expect(await projects.boundingBox()).toEqual(before);
    await expect(projects).toHaveCSS('transform', 'none');
  });

  test('marks the active collection with weight, a dark icon and aria-current', async ({
    page,
  }) => {
    await open(page, tasksPath);

    const style = (name: string) =>
      navLink(page, name).evaluate((link) => ({
        icon: getComputedStyle(link.querySelector('.fb-nav-item__icon')!).color,
        text: getComputedStyle(link).color,
        weight: getComputedStyle(link).fontWeight,
      }));

    const tasks = await style('Tasks');
    const projects = await style('Projects');

    expect(tasks.weight).toBe('600');
    expect(projects.weight).toBe('500');
    expect(tasks.icon).toBe(tasks.text);
    expect(projects.icon).not.toBe(tasks.icon);
    await expect(navLink(page, 'Tasks')).toHaveAttribute('aria-current', 'page');
  });

  test('rings every sidebar control on keyboard focus', async ({ page }) => {
    await open(page, tasksPath);

    const controls = [
      sidebar(page).getByRole('link', { name: 'Home' }),
      sidebar(page).getByRole('button', { name: 'Close sidebar' }),
      sidebar(page).getByRole('button', { name: 'Search' }),
      navLink(page, 'Projects'),
      sidebar(page).getByRole('button', { name: 'Account' }),
    ];

    await page.keyboard.press('Tab');

    for (const control of controls) {
      await control.focus();
      await page.keyboard.press('Shift+Tab');
      await page.keyboard.press('Tab');

      await expect(control).toBeFocused();
      expect(await control.evaluate((el) => getComputedStyle(el).outlineStyle)).not.toBe('none');
    }
  });

  test('draws the focus ring inside open rows, where the scroll area cannot clip it', async ({
    page,
  }) => {
    await open(page, tasksPath);

    for (const control of [navLink(page, 'Projects'), navLink(page, 'Tasks')]) {
      await control.focus();
      await page.keyboard.press('Shift+Tab');
      await page.keyboard.press('Tab');

      await expect(control).toBeFocused();
      expect(
        await control.evaluate((el) => parseFloat(getComputedStyle(el).outlineOffset)),
      ).toBeLessThan(0);
    }
  });

  test('puts Search first and opens the palette from it', async ({ page }) => {
    await open(page, tasksPath);

    const first = page.locator('.fb-app-sidebar__nav > *').first();

    await expect(first).toHaveAccessibleName('Search');

    await first.click();

    await expect(page.getByRole('dialog').getByRole('combobox')).toBeVisible();
  });

  test('folds System for a new user, as "System · N", under the app collections', async ({
    page,
  }) => {
    await open(page, tasksPath);

    const toggle = systemToggle(page);

    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle).toHaveText(/^System · \d+$/);
    await expect(navLink(page, 'Audit Logs')).toBeHidden();

    const files = await navLink(page, 'Files').boundingBox();
    const header = await toggle.boundingBox();

    expect(header!.y).toBeGreaterThan(files!.y);

    const saved = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        decodeURIComponent(response.url()).includes(systemKey),
    );

    await toggle.click();
    await saved;
    await expect(navLink(page, 'Audit Logs')).toBeVisible();

    await page.reload();
    await waitForNavSettled(page);

    await expect(systemToggle(page)).toHaveAttribute('aria-expanded', 'true');
  });

  test('opens System for a visit to one of its pages without saving it', async ({ page }) => {
    await open(page, '/collections/audit-logs');

    await expect(systemToggle(page)).toHaveAttribute('aria-expanded', 'true');
    await expect(navLink(page, 'Audit Logs')).toHaveAttribute('aria-current', 'page');

    await navLink(page, 'Tasks').click();
    await expect(page).toHaveURL(/\/collections\/tasks/);

    await expect(systemToggle(page)).toHaveAttribute('aria-expanded', 'false');

    const preference = await page.request.get(
      `/api/payload-preferences/${encodeURIComponent(systemKey)}`,
    );

    expect(
      preference.ok() ? ((await preference.json()) as { value?: unknown }).value : undefined,
    ).toBeFalsy();
  });

  test('opens the logo link in a new tab on a modifier click', async ({ context, page }) => {
    await open(page, tasksPath);

    const home = sidebar(page).getByRole('link', { name: 'Home' });

    await expect(home).toHaveAttribute('href', '/');

    const opened = context.waitForEvent('page');

    await home.click({ modifiers: ['ControlOrMeta'] });

    const tab = await opened;

    await tab.waitForLoadState();
    expect(new URL(tab.url()).pathname).toBe('/');
    await expect(page).toHaveURL(/\/collections\/tasks/);
    await tab.close();
  });
});

test.describe('phone drawer (614)', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  const headerToggle = (page: Page) => page.locator('.app-header__sidebar-toggle');

  async function openDrawer(page: Page) {
    await open(page, tasksPath);
    await expect(shell(page)).toHaveAttribute('data-nav-state', 'mobile-nav-closed');

    await headerToggle(page).click();

    await expect(shell(page)).toHaveAttribute('data-nav-state', 'mobile-nav-open');
  }

  test('slides in as a 272px modal and focuses the first nav link', async ({ page }) => {
    await openDrawer(page);

    await expect(shell(page)).toHaveAttribute('role', 'dialog');
    await expect(shell(page)).toHaveAttribute('aria-modal', 'true');
    await expect(shell(page)).toHaveAttribute('aria-label', 'Navigation');
    await expect(shell(page)).toHaveCSS('transition-duration', /0\.2s/);
    await expect(shell(page)).toHaveCSS('transform', 'none');
    await expect(navLink(page, 'Drive')).toBeFocused();

    expect((await shell(page).boundingBox())?.width).toBe(272);

    const { scrollWidth, innerWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));

    expect(scrollWidth).toBe(innerWidth);
  });

  test('keeps Tab inside the drawer, both ways', async ({ page }) => {
    await openDrawer(page);

    for (let step = 0; step < 25; step++) {
      await page.keyboard.press('Tab');
      expect(await shell(page).evaluate((el) => el.contains(document.activeElement))).toBe(true);
    }

    await sidebar(page).getByRole('link', { name: 'Home' }).focus();
    await page.keyboard.press('Shift+Tab');

    await expect(sidebar(page).getByRole('button', { name: 'Account' })).toBeFocused();
  });

  test('locks page scroll behind the backdrop', async ({ page }) => {
    await openDrawer(page);

    await expect
      .poll(() => page.evaluate(() => getComputedStyle(document.documentElement).overflow))
      .toBe('hidden');

    await page.mouse.move(370, 600);
    await page.mouse.wheel(0, 600);

    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });

  test('returns focus to the menu button when the tap that opened it did not focus it', async ({
    page,
  }) => {
    await open(page, tasksPath);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await headerToggle(page).dispatchEvent('click');
    await expect(shell(page)).toHaveAttribute('data-nav-state', 'mobile-nav-open');
    await expect(navLink(page, 'Drive')).toBeFocused();

    await page.keyboard.press('Escape');

    await expect(shell(page)).toHaveAttribute('data-nav-state', 'mobile-nav-closed');
    await expect(headerToggle(page)).toBeFocused();
  });

  test('closes on a left swipe and returns focus to the menu button', async ({ page }) => {
    await openDrawer(page);

    await page.mouse.move(220, 500);
    await page.mouse.down();
    await page.mouse.move(150, 505);
    await page.mouse.move(120, 508);
    await page.mouse.up();

    await expect(shell(page)).toHaveAttribute('data-nav-state', 'mobile-nav-closed');
    await expect(headerToggle(page)).toBeFocused();
    await expect
      .poll(() => page.evaluate(() => getComputedStyle(document.documentElement).overflow))
      .not.toBe('hidden');
  });
});

test.describe('phone drawer on touch (614)', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test('gives every drawer control a 44px tap target', async ({ page }) => {
    await open(page, tasksPath);
    await page.locator('.app-header__sidebar-toggle').tap();
    await expect(shell(page)).toHaveAttribute('data-nav-state', 'mobile-nav-open');

    const targets = [
      sidebar(page).getByRole('link', { name: 'Home' }),
      systemToggle(page),
      sidebar(page).getByRole('button', { name: /^Collections/ }),
      navLink(page, 'Tasks'),
    ];

    for (const target of targets) {
      const box = await target.boundingBox();

      expect(box!.height).toBeGreaterThanOrEqual(44);
      expect(box!.width).toBeGreaterThanOrEqual(44);
    }
  });
});
