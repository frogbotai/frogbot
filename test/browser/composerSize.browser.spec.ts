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
  '.fb-composer__end > :not(.fb-composer__extras), .fb-composer__end > .fb-composer__extras > *',
  '.fb-composer-add__button',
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
  '.fb-composer-add__icon',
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
      await expect(page.locator('.fb-composer-add__button')).toHaveCount(2);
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
      '.fb-composer-add__icon',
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
  test(`the mic grows into a recorder that hides the extras and stays clear of its neighbours at ${width}px, then shows Finishing`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await renderGallery(page, { css: css.standalone, js, theme: 'light', admin: false });

    const recorders = page.locator('.fb-mic-control--recording');

    await page.getByRole('button', { name: 'Dictate' }).nth(0).click();
    await page.getByRole('button', { name: 'Dictate' }).nth(0).click();
    await expect(recorders).toHaveCount(2);
    await expect(page.getByRole('button', { name: 'Dictate' })).toHaveCount(0);
    await expect(page.locator('.fb-composer__controls--recording')).toHaveCount(2);
    await expect(page.locator('.fb-composer__extras')).toHaveCount(4);

    for (const extras of await page.locator('.fb-composer__extras').all()) {
      await expect(extras).toBeHidden();
    }

    await expect(page.locator('.fb-mic-control__time')).toHaveText(['0:00', '0:00']);
    await page.mouse.move(0, 0);

    const layout = await recorders.evaluateAll((elements) =>
      elements.map((element) => {
        const box = element.getBoundingClientRect();
        const panel = element.closest('.fb-composer__panel')!.getBoundingClientRect();
        const start = [
          ...element.closest('.fb-composer__controls')!.querySelectorAll('.fb-composer__start > *'),
        ]
          .map((child) => child.getBoundingClientRect())
          .filter((child) => child.width > 2)
          .map(({ bottom, right }) => ({ bottom, right }))
          .reduce((edge, child) => ({
            right: Math.max(edge.right, child.right),
            bottom: Math.max(edge.bottom, child.bottom),
          }));

        const after = element.nextElementSibling!.getBoundingClientRect();
        const size = (selector: string) => {
          const { width, height } = element.querySelector(selector)!.getBoundingClientRect();

          return { width, height };
        };

        return {
          gapBefore: box.top >= start.bottom ? Infinity : box.left - start.right,
          gapAfter: after.left - box.right,
          sameRowAsSend: Math.abs(box.top + box.height / 2 - (after.top + after.height / 2)) < 1,
          inside:
            box.left >= panel.left &&
            box.right <= panel.right &&
            box.top >= panel.top &&
            box.bottom <= panel.bottom,
          lane: size('.fb-mic-control__lane'),
          waveform: size('.fb-dictation-waveform'),
          stop: size('.fb-mic-control__stop'),
          stopIcon: size('.fb-mic-control__stop-icon'),
        };
      }),
    );

    expect(layout).toHaveLength(2);

    for (const recorder of layout) {
      expect(recorder.gapBefore, 'clear of the controls before it').toBeGreaterThanOrEqual(1);
      expect(recorder.gapAfter, 'clear of Send or Stop').toBeGreaterThanOrEqual(1);
      expect(recorder.sameRowAsSend, 'on the row with Send or Stop').toBe(true);
      expect(recorder.inside, 'inside the panel').toBe(true);
      expect(recorder.lane.width, 'room for the waveform').toBeGreaterThan(40);
      expect(recorder.waveform.width).toBeCloseTo(recorder.lane.width, 0);
      expect(recorder.waveform.height).toBeGreaterThan(0);
      expect(recorder.stop.width).toBeCloseTo(28, 0);
      expect(recorder.stop.height).toBeCloseTo(28, 0);
      expect(recorder.stopIcon.width).toBeCloseTo(12, 0);
      expect(recorder.stopIcon.height).toBeCloseTo(12, 0);
    }

    const recorder = recorders.nth(0);

    await recorder.getByRole('button', { name: 'Stop dictation' }).click();

    const stop = recorder.getByRole('button', { name: 'Finishing dictation…' });

    await expect(stop).toHaveAttribute('aria-busy', 'true');
    await expect(stop).toHaveAttribute('aria-disabled', 'true');
    await expect(stop.locator('.fb-mic-control__spinner')).toBeVisible();
    await expect(recorder.locator('.fb-mic-control__finishing')).toHaveText('Finishing…');
    await expect(recorder.locator('.fb-dictation-waveform')).toHaveCount(0);
    await expect(recorder.locator('.fb-mic-control__time')).toHaveCount(0);
    await expect(page.getByRole('status').filter({ hasText: 'Finishing dictation' })).toHaveCount(
      1,
    );
    await expect(page.locator('.fb-composer__extras').nth(0)).toBeHidden();

    const spinner = await stop.locator('.fb-mic-control__spinner').boundingBox();

    expect(spinner?.width).toBeCloseTo(18, 0);
    expect(spinner?.height).toBeCloseTo(18, 0);

    await page.mouse.move(0, 0);
    await stop.hover();
    await expect(page.getByRole('tooltip')).toHaveText('Finishing dictation…');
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
