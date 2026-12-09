import path from 'node:path';

import { expect, type Page, test } from '@playwright/test';

import { type AdminTheme, setAdminTheme } from './__helpers/adminTheme';

const created: number[] = [];
const shots = process.env.SIDE_PANEL_MATRIX_DIR;
const notes = 'A long note line that makes the panel body scroll.\n'.repeat(80);

const panel = (page: Page) => page.locator('.fb-record-panel');
const bar = (page: Page) => page.locator('.fb-record-panel-header');
const start = (page: Page) => bar(page).locator('.fb-side-panel-bar__start');
const lead = (page: Page) => bar(page).locator('.fb-side-panel-bar__lead');
const crumbs = (page: Page) =>
  start(page).evaluate((node) =>
    [...node.children]
      .filter((child) => !child.classList.contains('fb-side-panel-bar__lead'))
      .map((child) => child.textContent)
      .join(''),
  );

const body = (page: Page) => page.locator('.fb-record-panel__body');
const title = (page: Page) => page.locator('.fb-record-panel__layer .fb-record-panel-title__input');

async function todo(page: Page, data: Record<string, unknown>) {
  const response = await page.request.post('/api/todos', { data });
  expect(response.ok()).toBe(true);
  const { doc } = (await response.json()) as { doc: { id: number } };
  created.push(doc.id);

  return doc.id;
}

async function budget(page: Page) {
  const parent = await todo(page, { notes, title: 'Budget feature' });
  const child = await todo(page, { notes, parent, title: 'Spec the cap rules' });

  return { child, parent };
}

async function openFromList(page: Page, name: string) {
  await page.goto('/collections/todos');
  await expect(page).toHaveURL(/limit=/);
  await page.locator('tbody tr', { hasText: name }).getByRole('link').first().click();
  await expect(title(page)).toHaveValue(name);
}

async function drillIn(page: Page) {
  await page.locator('.fb-panel-join').getByRole('button', { name: 'Spec the cap rules' }).click();
  await expect(title(page)).toHaveValue('Spec the cap rules');
}

async function goBack(page: Page) {
  await page.waitForFunction(
    () => (window.history.state as Record<string, unknown>)?.__NA === true,
  );

  await page.goBack();
}

async function scrollBody(page: Page) {
  await body(page).evaluate((node) => node.scrollTo(0, node.scrollHeight));
}

async function rightSide(page: Page) {
  return bar(page)
    .locator('.fb-side-panel-bar__end > *')
    .evaluateAll((nodes) =>
      nodes
        .filter((node) => node.checkVisibility())
        .map((node) => node.getAttribute('aria-label') ?? node.textContent?.trim()),
    );
}

async function shoot(page: Page, name: string) {
  if (!shots) return;
  const clip = (await panel(page).boundingBox())!;
  await page.screenshot({ clip, path: path.join(shots, `${name}.png`) });
}

const themes: AdminTheme[] = shots ? ['light', 'dark'] : ['light'];

test.afterEach(async ({ page }) => {
  for (const id of created.splice(0).reverse()) await page.request.delete(`/api/todos/${id}`);
});

for (const theme of themes) {
  test.describe(`side panel matrix, ${theme}`, () => {
    test.beforeEach(async ({ page }) => {
      await setAdminTheme(page, theme);
      await page.setViewportSize({ width: 1280, height: 640 });
    });

    test('1. opened from the view: only Mark complete on the left, the title once in the body', async ({
      page,
    }) => {
      await budget(page);
      await openFromList(page, 'Budget feature');

      await expect.poll(() => crumbs(page)).toBe('');
      await expect(lead(page).getByRole('button', { name: 'Mark complete' })).toBeVisible();
      expect(await rightSide(page)).toEqual(['More options', 'Open full page', 'Close']);
      await expect(bar(page).locator('.fb-side-panel-bar__title')).toHaveCount(0);
      await shoot(page, `${theme}-1-view`);
    });

    test('2. scrolled: the title moves into the bar', async ({ page }) => {
      await budget(page);
      await openFromList(page, 'Budget feature');

      await scrollBody(page);
      await expect.poll(() => crumbs(page)).toBe('Budget feature');
      await expect(bar(page).locator('.fb-side-panel-bar__title')).toBeVisible();
      await shoot(page, `${theme}-2-scrolled`);

      await body(page).evaluate((node) => node.scrollTo(0, 0));
      await expect.poll(() => crumbs(page)).toBe('');
    });

    test('3. drilled in from the panel: only the way back', async ({ page }) => {
      await budget(page);
      await openFromList(page, 'Budget feature');
      await drillIn(page);

      await expect.poll(() => crumbs(page)).toBe('Budget feature');
      await expect(bar(page).getByRole('button', { name: 'Back to Budget feature' })).toBeVisible();
      await expect(bar(page).locator('.fb-side-panel-bar__title')).toHaveCount(0);
      await shoot(page, `${theme}-3-drilled`);

      await bar(page).getByRole('button', { name: 'Back to Budget feature' }).click();
      await expect(title(page)).toHaveValue('Budget feature');
      await expect.poll(() => crumbs(page)).toBe('');
    });

    test('4. drilled in and scrolled: the way back, then the title; Completed', async ({
      page,
    }) => {
      await budget(page);
      await openFromList(page, 'Budget feature');
      await drillIn(page);

      await bar(page).getByRole('button', { name: 'Mark complete' }).click();

      await expect(bar(page).getByRole('button', { name: 'Completed' })).toHaveAttribute(
        'aria-pressed',
        'true',
      );

      await scrollBody(page);
      await expect.poll(() => crumbs(page)).toBe('Budget feature/Spec the cap rules');
      await shoot(page, `${theme}-4-drilled-scrolled`);
    });

    test('5. a shared link: the view behind already names the collection', async ({ page }) => {
      const { parent } = await budget(page);

      await page.goto(`/collections/todos?record=${parent}`);
      await expect(title(page)).toHaveValue('Budget feature');
      await expect(page.locator('.list-header__title, h1').first()).toContainText('Todos');
      await expect.poll(() => crumbs(page)).toBe('');
      await shoot(page, `${theme}-5-link`);
    });

    test('6. unsaved edits: Unsaved and Save in the status slot, left side empty', async ({
      page,
    }) => {
      await budget(page);
      await openFromList(page, 'Budget feature');

      await panel(page).locator('#field-notes').fill('Changed');
      await expect(bar(page).locator('.fb-record-panel-header__marker')).toHaveText('Unsaved');
      expect(await rightSide(page)).toEqual([
        'UnsavedSave',
        'More options',
        'Open full page',
        'Close',
      ]);
      await expect.poll(() => crumbs(page)).toBe('');
      await expect(lead(page)).toHaveCount(0);
      await shoot(page, `${theme}-6-unsaved`);
    });

    test('9. 375 px, drilled in and scrolled: icon-only Mark complete, the title truncates', async ({
      page,
    }) => {
      await page.setViewportSize({ width: 375, height: 640 });
      await budget(page);
      await openFromList(page, 'Budget feature');
      await drillIn(page);
      await scrollBody(page);

      await expect.poll(() => crumbs(page)).toBe('Budget feature/Spec the cap rules');
      await expect(bar(page).locator('.fb-record-panel-header__complete-label')).toBeHidden();
      await expect(bar(page).locator('.fb-record-panel-header__complete-icon')).toBeVisible();
      expect((await bar(page).boundingBox())!.height).toBeLessThan(64);

      for (const name of ['More options', 'Close']) {
        const box = (await bar(page).getByRole('button', { name }).boundingBox())!;
        expect(box.width).toBe(32);
        expect(box.x + box.width).toBeLessThanOrEqual(375);
      }

      await expect(bar(page).getByRole('button', { name: 'Open full page' })).toHaveCount(0);

      const crumbTitle = bar(page).locator('.fb-side-panel-bar__title');
      expect((await crumbTitle.boundingBox())!.width).toBeGreaterThan(30);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        375,
      );

      await shoot(page, `${theme}-9-narrow`);
    });

    test('10. the ••• menu: copy link, duplicate, create new, saved time, delete', async ({
      page,
    }) => {
      await budget(page);
      await openFromList(page, 'Budget feature');

      await bar(page).getByRole('button', { name: 'More options' }).click();
      const menu = page.getByRole('menu');

      await expect(menu.getByRole('menuitem')).toHaveText([
        'Copy link',
        'Duplicate',
        'Create New',
        'Delete',
      ]);
      await expect(menu.locator('.fb-side-panel-bar__note')).toHaveText(/^Saved /);
      await shoot(page, `${theme}-10-menu`);

      await page.keyboard.press('Escape');
      await expect(menu).toHaveCount(0);
      await expect(panel(page)).toHaveCount(1);
      await page.keyboard.press('Escape');
      await expect(panel(page)).toHaveCount(0);
    });
  });
}

test.describe('push or overlay', () => {
  test.beforeEach(async ({ page }) => {
    await page.request.delete('/api/payload-preferences/collection-todos-panel');
  });

  test.afterEach(async ({ page }) => {
    await page.request.delete('/api/payload-preferences/collection-todos-panel');
  });

  test('a wide window pushes the view; a 1000 px one floats the panel over it', async ({
    page,
  }) => {
    await budget(page);
    await page.setViewportSize({ width: 1800, height: 900 });
    await openFromList(page, 'Budget feature');

    const view = page.locator('main.collection-view');
    await expect(panel(page)).toHaveAttribute('data-layout', 'push');
    await expect(view).toHaveClass(/collection-view--panel-open/);

    await page.setViewportSize({ width: 1000, height: 800 });
    await expect(panel(page)).toHaveAttribute('data-layout', 'overlay');
    await expect(view).toHaveClass(/collection-view--panel-overlay/);
    expect(await view.evaluate((node) => getComputedStyle(node).paddingRight)).toBe('0px');
    expect(await panel(page).evaluate((node) => getComputedStyle(node).boxShadow)).not.toBe('none');

    await page.locator('main.collection-view .list-header__title').click();
    await expect(panel(page)).toHaveCount(0);
  });

  test('a saved width wider than the window allows shows clamped, and a double click resets it', async ({
    page,
  }) => {
    await budget(page);
    const saved = await page.request.post('/api/payload-preferences/collection-todos-panel', {
      data: { value: { width: 960 } },
    });

    expect(saved.ok()).toBe(true);
    await page.setViewportSize({ width: 1280, height: 800 });
    await openFromList(page, 'Budget feature');

    const view = page.locator('main.collection-view');
    const viewWidth = (await view.boundingBox())!.width;

    await expect
      .poll(async () => Math.round((await panel(page).boundingBox())!.width))
      .toBe(Math.round(viewWidth - 360));

    await panel(page)
      .getByRole('button', { name: /^Resize panel/ })
      .dblclick();

    await expect.poll(async () => Math.round((await panel(page).boundingBox())!.width)).toBe(560);
  });

  test('a click on the edge without a drag leaves a clamped saved width unchanged', async ({
    page,
  }) => {
    await budget(page);
    const prefs = '/api/payload-preferences/collection-todos-panel';
    const saved = await page.request.post(prefs, { data: { value: { width: 960 } } });

    expect(saved.ok()).toBe(true);
    await page.setViewportSize({ width: 1280, height: 800 });
    await openFromList(page, 'Budget feature');

    const handle = panel(page).getByRole('button', { name: /^Resize panel/ });
    const shown = Math.round((await panel(page).boundingBox())!.width);
    const widths: unknown[] = [];

    expect(shown).toBeLessThan(960);

    page.on('request', (request) => {
      if (request.method() === 'POST' && request.url().includes('collection-todos-panel')) {
        widths.push((request.postDataJSON() as { value?: { width?: number } }).value?.width);
      }
    });

    await handle.click();
    await handle.press('ArrowRight');

    await expect.poll(() => widths.length).toBeGreaterThan(0);
    expect(widths[0]).toBe(shown - 16);
  });
});

test.describe('phone sheet', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
  });

  test('a row opens a sheet over a dimmed list, with a grab handle and no expand button', async ({
    page,
  }) => {
    await budget(page);
    await openFromList(page, 'Budget feature');

    await expect(panel(page)).toHaveAttribute('data-layout', 'sheet');
    await expect(page.locator('.fb-record-panel__scrim')).toBeVisible();
    await expect(panel(page).locator('.fb-record-panel__grabber')).toBeVisible();
    await expect.poll(async () => (await panel(page).boundingBox())!.y).toBe(12);
    await expect(bar(page).getByRole('button', { name: 'Open full page' })).toHaveCount(0);

    const close = (await bar(page).getByRole('button', { name: 'Close' }).boundingBox())!;
    const more = (await bar(page).getByRole('button', { name: 'More options' }).boundingBox())!;

    expect(close.x).toBeLessThan(60);
    expect(more.x + more.width).toBeGreaterThan(330);

    await bar(page).getByRole('button', { name: 'More options' }).click();
    await expect(page.getByRole('menuitem', { name: 'Open full page' })).toBeVisible();
    await page.keyboard.press('Escape');

    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      390,
    );
  });

  test('a short swipe that stops springs back; a long one closes the sheet', async ({ page }) => {
    await budget(page);
    await openFromList(page, 'Budget feature');
    await expect.poll(async () => (await panel(page).boundingBox())?.y).toBe(12);
    const grab = await panel(page).locator('.fb-record-panel__header').boundingBox();
    const x = grab!.x + grab!.width / 2;
    const y = grab!.y + 4;

    const swipe = async (distance: number, end: number) => {
      await page.mouse.move(x, y);
      await page.mouse.down();

      for (let step = 1; step <= 6; step += 1) {
        await page.mouse.move(x, y + (distance * step) / 6);
      }

      await page.mouse.move(x, y + end);
      await page.mouse.up();
    };

    await swipe(60, 59);
    await expect(panel(page)).toHaveCount(1);
    expect(
      await panel(page).evaluate((node) =>
        node.getAnimations().map((animation) => (animation as CSSAnimation).animationName),
      ),
    ).not.toContain('fb-record-panel-sheet-in');
    await expect
      .poll(() => panel(page).evaluate((node) => (node as HTMLElement).style.transform))
      .toBe('');
    await expect.poll(async () => (await panel(page).boundingBox())!.y).toBe(12);

    await swipe(150, 150);
    await expect(panel(page)).toHaveCount(0);
    await expect.poll(() => new URL(page.url()).searchParams.get('record')).toBeNull();
  });

  test('a mostly sideways drag on the header keeps the sheet open', async ({ page }) => {
    await budget(page);
    await openFromList(page, 'Budget feature');
    const grab = (await panel(page).locator('.fb-record-panel__header').boundingBox())!;
    const x = grab.x + 40;
    const y = grab.y + 4;

    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 100, y + 40);
    await page.mouse.move(x + 260, y + 130);
    await page.mouse.up();

    await expect(panel(page)).toHaveCount(1);
    await expect
      .poll(() => panel(page).evaluate((node) => (node as HTMLElement).style.transform))
      .toBe('');
  });

  test('Back closes a Create sheet after an earlier one was closed with ✕', async ({ page }) => {
    await budget(page);
    await openFromList(page, 'Budget feature');

    const createNew = async () => {
      await bar(page).getByRole('button', { name: 'More options' }).click();
      await page.getByRole('menuitem', { name: 'Create New' }).click();
      await expect(title(page)).toHaveValue('');
    };

    await createNew();
    await bar(page).getByRole('button', { name: 'Close' }).click();
    await expect(panel(page)).toHaveCount(0);

    await page
      .locator('tbody tr', { hasText: 'Spec the cap rules' })
      .getByRole('link')
      .first()
      .click();

    await expect(title(page)).toHaveValue('Spec the cap rules');
    await createNew();

    await goBack(page);

    await expect(panel(page)).toHaveCount(0);
    expect(new URL(page.url()).pathname).toBe('/collections/todos');
  });

  test('Back closes a Create sheet opened after closing a shared link', async ({ page }) => {
    const { parent } = await budget(page);

    await page.goto(`/collections/todos?record=${parent}`);
    await expect(title(page)).toHaveValue('Budget feature');
    await bar(page).getByRole('button', { name: 'Close' }).click();
    await expect(panel(page)).toHaveCount(0);
    await expect.poll(() => new URL(page.url()).searchParams.get('record')).toBeNull();

    await page
      .locator('tbody tr', { hasText: 'Spec the cap rules' })
      .getByRole('link')
      .first()
      .click();

    await expect(title(page)).toHaveValue('Spec the cap rules');
    await bar(page).getByRole('button', { name: 'More options' }).click();
    await page.getByRole('menuitem', { name: 'Create New' }).click();
    await expect(title(page)).toHaveValue('');

    await goBack(page);

    await expect(panel(page)).toHaveCount(0);
    expect(new URL(page.url()).pathname).toBe('/collections/todos');
  });

  test('Back closes the sheet and stays on the list', async ({ page }) => {
    await budget(page);
    await openFromList(page, 'Budget feature');

    await goBack(page);

    await expect(panel(page)).toHaveCount(0);
    expect(new URL(page.url()).pathname).toBe('/collections/todos');
    expect(new URL(page.url()).searchParams.get('record')).toBeNull();
  });
});
