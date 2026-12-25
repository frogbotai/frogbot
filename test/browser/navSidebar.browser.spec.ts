import { expect, type Page, test } from '@playwright/test';

import { setNavPreference, waitForNavSettled } from './__helpers/sidebar';

const tasksPath = '/collections/tasks';

const shell = (page: Page) => page.locator('.fb-nav-shell');
const sidebar = (page: Page) => page.locator('.fb-app-sidebar');
const navLink = (page: Page, name: string) =>
  sidebar(page).getByRole('link', { name, exact: true });

async function open(page: Page, path: string) {
  await setNavPreference(page, true);
  await page.goto(path);
  await waitForNavSettled(page);
}

test.afterAll(async ({ request }) => {
  await request.post('/api/payload-preferences/nav', { data: { value: { open: true } } });
});

test.describe('open sidebar (602, 604)', () => {
  test.use({ viewport: { width: 1600, height: 1000 } });

  test('is 272px wide with 32px rows and a 1px gap', async ({ page }) => {
    await open(page, tasksPath);

    await expect
      .poll(() => shell(page).evaluate((el) => el.getBoundingClientRect().width))
      .toBe(272);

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

  test('marks the active collection with weight, a dark icon and aria-current', async ({
    page,
  }) => {
    await open(page, tasksPath);

    const style = (name: string) =>
      navLink(page, name).evaluate(async (link) => {
        await Promise.all(
          link.getAnimations({ subtree: true }).map((animation) => animation.finished),
        );

        return {
          icon: getComputedStyle(link.querySelector('.fb-nav-item__icon')!).color,
          text: getComputedStyle(link).color,
          weight: getComputedStyle(link).fontWeight,
        };
      });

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

  test('focuses nothing on load with the sidebar saved open', async ({ page }) => {
    await open(page, tasksPath);
    await expect(shell(page)).toHaveAttribute('data-nav-state', 'mobile-nav-closed');

    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
    await expect(headerToggle(page)).not.toBeFocused();
  });

  test('opens as a 272px modal and focuses the first nav link', async ({ page }) => {
    await openDrawer(page);

    await expect(shell(page)).toHaveAttribute('role', 'dialog');
    await expect(shell(page)).toHaveAttribute('aria-modal', 'true');
    await expect(shell(page)).toHaveAttribute('aria-label', 'Navigation');
    await expect(navLink(page, 'New chat')).toBeFocused();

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
    await expect(navLink(page, 'New chat')).toBeFocused();

    await page.keyboard.press('Escape');

    await expect(shell(page)).toHaveAttribute('data-nav-state', 'mobile-nav-closed');
    await expect(headerToggle(page)).toBeFocused();
  });
});
