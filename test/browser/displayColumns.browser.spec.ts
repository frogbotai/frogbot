import path from 'node:path';

import { expect, type Page, test } from '@playwright/test';

import { adminStack, buildGallery, renderGallery, stylesheet } from './fixtures/ui-parity/build';

let js = '';
let css = '';

test.beforeAll(async () => {
  [js, css] = await Promise.all([
    buildGallery(path.join(import.meta.dirname, 'fixtures', 'ui-parity', 'display-columns.tsx')),
    stylesheet([
      ...adminStack,
      path.join(import.meta.dirname, '../../packages/ui/src/admin/views/controls/ViewControls.css'),
    ]),
  ]);
});

const grip = (page: Page, label: string) => page.getByLabel(`Drag to reorder: ${label}`);
const columns = async (page: Page) =>
  JSON.parse((await page.locator('[data-columns]').textContent()) ?? '[]') as string[];

const center = async (page: Page, label: string) => {
  const box = (await grip(page, label).boundingBox())!;

  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

for (const theme of ['light', 'dark'] as const) {
  test(`a dragged column shows once, opaque, over an empty placeholder (${theme})`, async ({
    page,
  }) => {
    await renderGallery(page, { css, js, theme, admin: true });

    await expect(grip(page, 'Status').locator('svg path')).toHaveCount(6);
    await expect(grip(page, 'Status')).toHaveCSS('cursor', 'grab');

    const from = await center(page, 'Status');
    const to = await center(page, 'Due date');

    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x, from.y + 8, { steps: 2 });
    await page.mouse.move(to.x, to.y + 4, { steps: 8 });

    const overlay = page.locator('.fb-display__column--overlay');
    const placeholder = page.locator('.fb-display__column--placeholder');

    await expect(overlay).toHaveCount(1);
    await expect(placeholder).toHaveCount(1);
    await expect(overlay).toHaveCSS('opacity', '1');
    expect(await overlay.evaluate((node) => getComputedStyle(node).backgroundColor)).not.toBe(
      'rgba(0, 0, 0, 0)',
    );

    expect(
      await page.evaluate(
        () =>
          [...document.querySelectorAll('.fb-display__column')].filter(
            (row) =>
              row.textContent === 'Status' &&
              [...row.querySelectorAll('*')].some(
                (node) => node.textContent && getComputedStyle(node).visibility === 'visible',
              ),
          ).length,
      ),
    ).toBe(1);

    const rows = await page.evaluate(() =>
      [...document.querySelectorAll('.fb-display__column:not(.fb-display__column--overlay)')].map(
        (row) => {
          const box = row.getBoundingClientRect();

          return [box.top, box.bottom];
        },
      ),
    );

    const sorted = rows.sort((a, b) => a[0] - b[0]);

    for (let index = 1; index < sorted.length; index++) {
      expect(sorted[index][0]).toBeGreaterThanOrEqual(sorted[index - 1][1] - 0.5);
    }

    await page.mouse.up();

    await expect(overlay).toHaveCount(0);
    await expect(placeholder).toHaveCount(0);
    expect(await columns(page)).toEqual(['title', '-priority', 'due', 'status', '-owner']);
    expect(await page.evaluate(() => window.getSelection()?.toString())).toBe('');
  });
}

test('moves a column with the keyboard from its grip', async ({ page }) => {
  await renderGallery(page, { css, js, theme: 'light', admin: true });

  await grip(page, 'Title').focus();
  await page.keyboard.press('Space');
  await expect(page.locator('.fb-display__column--overlay')).toHaveCount(1);

  const placeholder = page.locator('.fb-display__column--placeholder');

  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );

  await page.keyboard.press('ArrowDown');
  await expect(placeholder).toHaveAttribute('style', /translate3d\(0px, 28px/);
  await page.keyboard.press('ArrowDown');
  await expect(placeholder).toHaveAttribute('style', /translate3d\(0px, 56px/);
  await page.keyboard.press('Space');

  await expect.poll(() => columns(page)).toEqual(['status', '-priority', 'title', 'due', '-owner']);
  await expect(grip(page, 'Title')).toBeFocused();
});

test('the check item toggles a column, and pressing the grip does not', async ({ page }) => {
  await renderGallery(page, { css, js, theme: 'light', admin: true });

  const at = await center(page, 'Priority');

  await page.mouse.click(at.x, at.y);
  expect(await columns(page)).toContain('-priority');

  await page.getByRole('menuitemcheckbox', { name: 'Priority' }).click();
  expect(await columns(page)).toContain('priority');
});
