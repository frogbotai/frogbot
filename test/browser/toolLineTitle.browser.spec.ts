import path from 'node:path';

import { expect, test } from '@playwright/test';

import {
  buildGallery,
  fontsCss,
  renderGallery,
  standaloneStack,
  stylesheet,
} from './fixtures/ui-parity/build';

let js = '';
let css = '';

test.beforeAll(async () => {
  [js, css] = await Promise.all([
    buildGallery(path.join(import.meta.dirname, 'fixtures', 'ui-parity', 'tool-line.tsx')),
    stylesheet([...standaloneStack, fontsCss]),
  ]);
});

for (const theme of ['light', 'dark'] as const) {
  test(`a step line keeps its tool name on one line beside a long input (${theme})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await renderGallery(page, { css, js, theme, admin: false });

    const rows = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('[data-row]')].map((row) => {
        const header = row.querySelector('.fb-tool-card__header')!.getBoundingClientRect();
        const title = row.querySelector<HTMLElement>('.fb-tool-card__title')!;
        const subtitle = row.querySelector('.fb-tool-card__subtitle')?.getBoundingClientRect();
        const lineHeight = Number.parseFloat(getComputedStyle(title).lineHeight);

        return {
          row: row.dataset.row,
          width: row.getBoundingClientRect().width,
          headerHeight: header.height,
          headerRight: header.right,
          rowRight: row.getBoundingClientRect().right,
          titleLines: Math.round(title.getBoundingClientRect().height / lineHeight),
          titleWidth: title.getBoundingClientRect().width,
          titleFits: title.scrollWidth <= title.clientWidth,
          subtitleWidth: subtitle?.width,
        };
      }),
    );

    expect(rows).toHaveLength(18);

    for (const row of rows) {
      expect.soft(row.titleLines, row.row).toBe(1);
      expect.soft(row.headerHeight, row.row).toBeLessThanOrEqual(24);
      expect.soft(row.headerRight, row.row).toBeLessThanOrEqual(row.rowRight + 0.5);
    }

    const generate = rows.filter((row) => row.row!.endsWith('-0'));

    for (const row of generate) {
      expect.soft(row.titleFits, `${row.row} shows the whole name`).toBe(true);
      expect.soft(row.subtitleWidth, `${row.row} keeps room for the input`).toBeGreaterThan(0);
    }
  });
}

test('a right-to-left input runs and cuts off in its own direction, after the name', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await renderGallery(page, { css, js, theme: 'light', admin: false });

  const row = await page.evaluate(() => {
    const root = document.querySelector<HTMLElement>('[data-rtl-input]')!;
    const title = root.querySelector('.fb-tool-card__title')!.getBoundingClientRect();
    const subtitle = root.querySelector<HTMLElement>('.fb-tool-card__subtitle')!;
    const box = subtitle.getBoundingClientRect();

    return {
      direction: getComputedStyle(subtitle).direction,
      truncated: subtitle.scrollWidth > subtitle.clientWidth,
      afterTitle: box.left >= title.right,
      insideRow: box.right <= root.getBoundingClientRect().right + 0.5,
      height: root.querySelector('.fb-tool-card__header')!.getBoundingClientRect().height,
    };
  });

  expect(row).toEqual({
    direction: 'rtl',
    truncated: true,
    afterTitle: true,
    insideRow: true,
    height: expect.any(Number),
  });
  expect(row.height).toBeLessThanOrEqual(24);
});

test('the opened step shows the full input', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await renderGallery(page, { css, js, theme: 'light', admin: false });

  const row = page.locator('[data-row="518-done-0"]');

  await row.locator('.fb-tool-card__header').click();
  await expect(row.locator('.fb-tool-card__body')).toContainText('aspectRatio: 16:9');
});
