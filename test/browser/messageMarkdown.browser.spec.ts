import path from 'node:path';

import { expect, type Page, test } from '@playwright/test';

import {
  adminStack,
  buildGallery,
  fontsCss,
  renderGallery,
  standaloneStack,
  stylesheet,
} from './fixtures/ui-parity/build';

let js = '';
const css = { standalone: '', admin: '' };

test.beforeAll(async () => {
  [js, css.standalone, css.admin] = await Promise.all([
    buildGallery(path.join(import.meta.dirname, 'fixtures', 'ui-parity', 'message-markdown.tsx')),
    stylesheet([...standaloneStack, fontsCss]),
    stylesheet([...adminStack, fontsCss]),
  ]);
});

const measure = (page: Page) =>
  page.evaluate(() => {
    const content = document.querySelector('.fb-message__content')!;
    const nested = '.fb-markdown__list-item *, .fb-markdown__blockquote *';
    const blocks = [
      ...content.querySelectorAll(
        '.fb-markdown__paragraph, .fb-code-block, .fb-markdown__unordered-list, .fb-markdown__ordered-list, .fb-markdown__heading-2, .fb-markdown__blockquote',
      ),
    ].filter((element) => !element.matches(nested));

    const box = (element: Element) => element.getBoundingClientRect();
    const gaps = (elements: Element[]) =>
      elements.slice(1).map((element, index) => ({
        between: `${elements[index].tagName} > ${element.tagName}`,
        gap: Math.round(box(element).top - box(elements[index]).bottom),
      }));

    const heading = blocks.findIndex((element) => element.tagName === 'H2');
    const items = [...content.querySelectorAll('.fb-markdown__unordered-list > li')];
    const loose = content.querySelector('.fb-markdown__ordered-list > li')!;

    return {
      blocks: gaps(blocks),
      aboveHeading: gaps(blocks)[heading - 1].gap,
      belowHeading: gaps(blocks)[heading].gap,
      items: gaps(items).map(({ gap }) => gap),
      loose: gaps([...loose.children]).map(({ gap }) => gap),
    };
  });

for (const host of ['standalone', 'admin'] as const) {
  test(`assistant markdown blocks keep a vertical rhythm (${host})`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 720, height: 1200 });

    for (const theme of ['light', 'dark'] as const) {
      await renderGallery(page, { css: css[host], js, theme, admin: host === 'admin' });

      await page
        .locator('#g')
        .screenshot({ path: testInfo.outputPath(`message-markdown-${host}-${theme}.png`) });
    }

    const measured = await measure(page);

    expect(measured.blocks).toHaveLength(11);

    for (const { between, gap } of measured.blocks) {
      expect(gap, between).toBeGreaterThanOrEqual(8);
    }

    expect(measured.aboveHeading).toBeGreaterThan(measured.belowHeading);

    for (const gap of measured.items) expect(gap).toBeGreaterThanOrEqual(2);

    for (const gap of measured.loose) expect(gap).toBeGreaterThanOrEqual(6);
  });
}
