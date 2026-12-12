import path from 'node:path';

import { expect, test } from '@playwright/test';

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
    buildGallery(path.join(import.meta.dirname, 'fixtures', 'ui-parity', 'composer-size.tsx')),
    stylesheet([...standaloneStack, fontsCss]),
    stylesheet([...adminStack, fontsCss]),
  ]);
});

const round = [
  '.fb-composer__end > *',
  '.fb-attachments__add',
  '.fb-mic-control__button',
  '.fb-page-context-button__trigger',
];

const pickers = [
  '.fb-model-selector__trigger',
  '.fb-composer-select__trigger',
  '.fb-tool-selector__trigger',
];

const icons = [
  '.fb-composer__action-icon',
  '.fb-attachments__add-icon',
  '.fb-mic-control__icon',
  '.fb-page-context-button__trigger-icon',
  '.fb-tool-selector__trigger-icon',
  '.fb-composer-select__trigger .fb-composer-select__icon',
];

for (const host of ['standalone', 'admin'] as const) {
  for (const width of [1280, 375]) {
    test(`${host} composer controls are 28px with 18px icons and an 8px gap under the text at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 800 });
      await renderGallery(page, { css: css[host], js, theme: 'light', admin: host === 'admin' });
      await expect(page.locator('.fb-mic-control__button')).toHaveCount(2);
      await expect(page.locator('.fb-attachments__add')).toHaveCount(2);
      await expect(page.locator('.fb-composer__stop')).toHaveCount(1);
      await expect(page.locator('.fb-composer__submit')).toHaveCount(1);

      const sizes = await page.evaluate(
        ({ round, pickers, icons }) => {
          const measure = (selector: string) =>
            [...document.querySelectorAll(selector)].map((element) => {
              const { width, height } = element.getBoundingClientRect();

              return { width, height };
            });

          const each = (selectors: string[]) =>
            Object.fromEntries(selectors.map((selector) => [selector, measure(selector)]));

          return {
            round: each(round),
            pickers: each(pickers),
            icons: each(icons),
            controls: measure('.fb-composer__controls'),
            fontSizes: [...document.querySelectorAll('.fb-composer__input')].map(
              (input) => getComputedStyle(input).fontSize,
            ),
            gaps: [...document.querySelectorAll('.fb-composer__panel')].map(
              (panel) =>
                panel.querySelector('.fb-composer__controls')!.getBoundingClientRect().top -
                panel.querySelector('.fb-composer__input')!.getBoundingClientRect().bottom,
            ),
          };
        },
        { round, pickers, icons },
      );

      for (const [selector, boxes] of Object.entries(sizes.round)) {
        expect(boxes.length, selector).toBeGreaterThan(0);

        for (const box of boxes) {
          expect(box.width, `${selector} width`).toBeCloseTo(28, 0);
          expect(box.height, `${selector} height`).toBeCloseTo(28, 0);
        }
      }

      for (const [selector, boxes] of Object.entries(sizes.pickers)) {
        expect(boxes.length, selector).toBeGreaterThan(0);

        for (const box of boxes) expect(box.height, `${selector} height`).toBeCloseTo(28, 0);
      }

      for (const [selector, boxes] of Object.entries(sizes.icons)) {
        expect(boxes.length, selector).toBeGreaterThan(0);

        for (const box of boxes) {
          expect(box.width, `${selector} width`).toBeCloseTo(18, 0);
          expect(box.height, `${selector} height`).toBeCloseTo(18, 0);
        }
      }

      expect(sizes.controls).toHaveLength(2);

      const maxRows = ({ 1280: 1, 375: 3 } as Record<number, number>)[width];

      for (const box of sizes.controls) {
        const rows = Math.max(1, Math.round((box.height + 4) / 32));

        expect(rows, 'controls rows').toBeLessThanOrEqual(maxRows);
        expect(box.height, 'controls height: whole 28px rows, 4px apart').toBeCloseTo(
          rows * 28 + (rows - 1) * 4,
          0,
        );
      }

      expect(sizes.fontSizes).toEqual(['14px', '14px']);
      expect(sizes.gaps).toHaveLength(2);

      for (const gap of sizes.gaps) expect(gap, 'gap under the text').toBeCloseTo(8, 0);
    });
  }
}

for (const host of ['standalone', 'admin'] as const) {
  test(`${host} --fb-composer-action-size sizes the round buttons, keeps 18px icons and leaves them apart`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await renderGallery(page, { css: css[host], js, theme: 'light', admin: host === 'admin' });
    await page.addStyleTag({ content: ':root { --fb-composer-action-size: 36px; }' });
    await expect(page.locator('.fb-composer__stop')).toHaveCount(1);

    const sized = ['.fb-composer__action', ...round.slice(1)];
    const glyphs = [
      '.fb-composer__action-icon',
      '.fb-attachments__add-icon',
      '.fb-mic-control__icon',
      '.fb-page-context-button__trigger-icon',
    ];

    const measured = await page.evaluate(
      ({ sized, glyphs }) => {
        const boxes = (selector: string) =>
          [...document.querySelectorAll(selector)].map((element) => {
            const { width, height } = element.getBoundingClientRect();

            return { width, height };
          });

        const overlaps = [...document.querySelectorAll('.fb-composer__controls')].flatMap((row) => {
          const buttons = [...row.querySelectorAll(sized.join(','))].map((button) =>
            button.getBoundingClientRect(),
          );

          return buttons.slice(1).map((box, index) => buttons[index].right - box.left);
        });

        return {
          buttons: sized.flatMap(boxes),
          icons: glyphs.flatMap(boxes),
          overlaps,
        };
      },
      { sized, glyphs },
    );

    expect(measured.buttons.length).toBeGreaterThanOrEqual(8);
    expect(measured.icons.length).toBeGreaterThanOrEqual(8);
    expect(measured.overlaps.length).toBeGreaterThan(0);

    for (const box of measured.buttons) {
      expect(box.width).toBeCloseTo(36, 0);
      expect(box.height).toBeCloseTo(36, 0);
    }

    for (const box of measured.icons) {
      expect(box.width).toBeCloseTo(18, 0);
      expect(box.height).toBeCloseTo(18, 0);
    }

    for (const overlap of measured.overlaps) {
      expect(overlap, 'neighbours overlap').toBeLessThanOrEqual(0.5);
    }
  });
}

for (const width of [1280, 375]) {
  test(`the mic's recording ring clears its neighbours and the panel edge at ${width}px, and is gone while transcribing`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await renderGallery(page, { css: css.standalone, js, theme: 'light', admin: false });

    const mics = page.locator('.fb-mic-control__button');
    const indicators = page.locator('.fb-mic-control__indicator');

    await mics.nth(0).click();
    await mics.nth(1).click();
    await expect(indicators.nth(0)).toHaveClass(/fb-mic-control__indicator--active/);
    await expect(indicators.nth(1)).toHaveClass(/fb-mic-control__indicator--active/);
    await page.mouse.move(0, 0);

    const rings = await indicators.evaluateAll((elements) =>
      elements.map((element) => {
        const shadow = getComputedStyle(element).boxShadow;
        const width = Number.parseFloat(shadow.split(' ').at(-1)!);
        const box = element.getBoundingClientRect();
        const control = element.closest('.fb-mic-control')!;
        const panel = element.closest('.fb-composer__panel')!.getBoundingClientRect();
        const before = control.previousElementSibling?.getBoundingClientRect();
        const after = control.nextElementSibling!.getBoundingClientRect();

        return {
          shadows: shadow.split('px,').length,
          width,
          gapBefore: before ? box.left - width - before.right : Infinity,
          gapAfter: after.left - (box.right + width),
          inside:
            box.left - width >= panel.left &&
            box.right + width <= panel.right &&
            box.top - width >= panel.top &&
            box.bottom + width <= panel.bottom,
        };
      }),
    );

    expect(rings).toHaveLength(2);
    expect(rings[1]?.gapBefore, 'the Stop composer has a control before the mic').not.toBe(
      Infinity,
    );

    for (const ring of rings) {
      expect(ring.shadows, 'one ring').toBe(1);
      expect(ring.width).toBe(3);
      expect(ring.gapBefore, 'clear of the control before it').toBeGreaterThanOrEqual(1);
      expect(ring.gapAfter, 'clear of Send or Stop').toBeGreaterThanOrEqual(1);
      expect(ring.inside, 'inside the panel').toBe(true);
    }

    const mic = mics.nth(0);
    const indicator = indicators.nth(0);

    await mic.click();
    await expect(mic).toHaveAttribute('aria-busy', 'true');
    await expect(indicator).not.toHaveClass(/fb-mic-control__indicator--active/);
    await expect(indicator).toHaveCSS('box-shadow', 'none');
    await expect(mic.locator('.fb-mic-control__spinner')).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: 'Transcribing…' })).toHaveCount(1);
  });
}

for (const theme of ['light', 'dark'] as const) {
  test(`the ${theme} stop icon is one even fill with no stroke, at rest and on hover`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await renderGallery(page, { css: css.admin, js, theme, admin: true });

    const stop = page.locator('.fb-composer__stop');
    const paint = () =>
      stop.locator('svg > *').evaluate((shape) => {
        const style = getComputedStyle(shape);
        const { width, height } = shape.getBoundingClientRect();

        return { fill: style.fill, stroke: style.stroke, width, height };
      });

    const expectEvenFill = (shape: Awaited<ReturnType<typeof paint>>, state: string) => {
      expect(shape.stroke, state).toBe('none');
      expect(shape.fill, state).not.toBe('none');
      expect(shape.width, `${state} width`).toBeCloseTo(15, 0);
      expect(shape.height, `${state} height`).toBeCloseTo(15, 0);
    };

    expectEvenFill(await paint(), 'at rest');
    await stop.hover();
    expectEvenFill(await paint(), 'hovered');
  });
}

test('the stop button shows a ring only on keyboard focus', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await renderGallery(page, { css: css.standalone, js, theme: 'light', admin: false });

  const stop = page.locator('.fb-composer__stop');
  const outline = () =>
    stop.evaluate((button) => {
      const style = getComputedStyle(button);

      return { style: style.outlineStyle, width: style.outlineWidth };
    });

  await stop.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(stop).toBeFocused();
  expect(await outline()).toEqual({ style: 'solid', width: '2px' });

  await page.locator('body').click({ position: { x: 1, y: 1 } });
  await stop.click();
  await expect(stop).toBeFocused();
  expect((await outline()).style).toBe('none');
});
