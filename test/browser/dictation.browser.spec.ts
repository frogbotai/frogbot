import path from 'node:path';

import { expect, type Page, test } from '@playwright/test';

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
    buildGallery(path.join(import.meta.dirname, 'fixtures', 'ui-parity', 'dictation.tsx')),
    stylesheet([...standaloneStack, fontsCss]),
  ]);
});

const say = (page: Page, text: string, final = false) =>
  page.evaluate(([text, final]) => window.say(text, final), [text, final] as const);

for (const theme of ['light', 'dark'] as const) {
  for (const width of [1280, 375]) {
    test(`shows final words normal and the unfinished tail faded, ${theme} at ${width}px`, async ({
      page,
    }, info) => {
      await page.setViewportSize({ width, height: 260 });
      await renderGallery(page, { css, js, theme, admin: false });

      const mic = page.getByRole('button', { name: 'Dictate' });
      const input = page.getByRole('textbox', { name: 'Message' });

      await mic.click();
      await expect(page.locator('.fb-mic-control--recording')).toBeVisible();
      await say(page, 'Mention the new pricing', true);
      await say(page, 'and the');
      await say(page, 'and the beta date');

      const partial = page.locator('.fb-composer__partial');

      await expect(partial).toHaveText(' and the beta date');
      await expect(input).toContainText(
        'Draft the launch note. Mention the new pricing and the beta date',
      );

      const [settledColor, partialColor] = await Promise.all([
        input
          .locator('span:not(.fb-composer__partial)')
          .first()
          .evaluate((el) => getComputedStyle(el).color),
        partial.evaluate((el) => getComputedStyle(el).color),
      ]);

      expect(partialColor).not.toBe(settledColor);
      await expect(page.locator('.fb-mic-control__time')).toHaveText('0:02');
      await page.screenshot({ path: info.outputPath(`dictating-${theme}-${width}.png`) });

      await page.getByRole('button', { name: 'Stop dictation' }).click();
      await expect(partial).toHaveCount(0);
      await expect(input).toHaveText(
        'Draft the launch note. Mention the new pricing and the beta date',
      );
      await expect(page.locator('.fb-mic-control--recording')).toHaveCount(0);
      await page.screenshot({ path: info.outputPath(`stopped-${theme}-${width}.png`) });
    });
  }
}

const fail = (page: Page, message: string) =>
  page.evaluate((message) => window.fail(message), message);

for (const theme of ['light', 'dark'] as const) {
  for (const width of [1280, 375]) {
    test(`a dictation error shows as a toast above the composer, ${theme} at ${width}px`, async ({
      page,
    }, info) => {
      await page.setViewportSize({ width, height: 320 });
      await renderGallery(page, { css, js, theme, admin: false });

      await page.locator('#g').evaluate((el) => {
        el.style.paddingTop = '160px';
      });

      const mic = page.getByRole('button', { name: 'Dictate' });
      const send = page.getByRole('button', { name: 'Send' });
      const [micBefore, sendBefore] = await Promise.all([mic.boundingBox(), send.boundingBox()]);

      await mic.click();
      await expect(page.locator('.fb-mic-control--recording')).toBeVisible();
      await fail(page, 'The security token included in the request is invalid');

      const toast = page.getByRole('alert');

      await expect(toast).toHaveText('The security token included in the request is invalid');
      await expect(mic).toBeVisible();
      await page.screenshot({ path: info.outputPath(`error-${theme}-${width}.png`) });

      const [micAfter, sendAfter, toastBox, composer] = await Promise.all([
        mic.boundingBox(),
        send.boundingBox(),
        toast.boundingBox(),
        page.locator('.fb-composer').boundingBox(),
      ]);

      expect(micAfter).toEqual(micBefore);
      expect(sendAfter).toEqual(sendBefore);
      expect(toastBox!.y + toastBox!.height).toBeLessThanOrEqual(composer!.y);
      expect(toastBox!.x).toBeGreaterThanOrEqual(0);
      expect(toastBox!.x + toastBox!.width).toBeLessThanOrEqual(width);
      expect(
        await toast.evaluate((el) => {
          const { x, y, width, height } = el.getBoundingClientRect();

          return el.contains(document.elementFromPoint(x + width / 2, y + height / 2));
        }),
      ).toBe(true);
    });
  }
}

async function open(page: Page) {
  await page.setViewportSize({ width: 1280, height: 260 });
  await renderGallery(page, { css, js, theme: 'light', admin: false });

  return {
    input: page.getByRole('textbox', { name: 'Message' }),
    mic: page.getByRole('button', { name: 'Dictate' }),
    stop: page.getByRole('button', { name: 'Stop dictation' }),
    active: page.locator('.fb-mic-control--recording'),
  };
}

test('Enter mid-dictation sends the faded words too', async ({ page }) => {
  const { input, mic, active } = await open(page);

  await input.click();
  await page.keyboard.press('End');
  await mic.click();
  await expect(active).toBeVisible();
  await say(page, 'Mention the new pricing', true);
  await say(page, 'and the beta date');
  await input.press('Enter');
  await expect(input).toHaveText('');
  await input.press('ArrowUp');

  await expect(input).toHaveText(
    'Draft the launch note. Mention the new pricing and the beta date',
  );
});

test('a second dictation continues after the first when the person clicked into the text', async ({
  page,
}) => {
  const { input, mic, stop, active } = await open(page);

  await input.click();
  await page.keyboard.press('End');
  await mic.click();
  await expect(active).toBeVisible();
  await say(page, 'one', true);
  await stop.click();
  await expect(input).toHaveText('Draft the launch note. one');
  await expect(active).toHaveCount(0);
  await mic.click();
  await expect(active).toBeVisible();
  await say(page, 'two', true);
  await stop.click();
  await expect(input).toHaveText('Draft the launch note. one two');
});

test('keyboard focus moves from Dictate to Stop and back', async ({ page }) => {
  await renderGallery(page, { css, js, theme: 'light', admin: false });

  const mic = page.getByRole('button', { name: 'Dictate' });
  const stop = page.getByRole('button', { name: 'Stop dictation' });

  await mic.focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Enter');
  await expect(stop).toBeFocused();
  await expect(page.locator('.fb-mic-control__time')).toHaveText('0:01');
  await page.keyboard.press('Enter');
  await expect(mic).toBeFocused();
});

test('the status live region stays the same node when recording starts', async ({ page }) => {
  await renderGallery(page, { css, js, theme: 'light', admin: false });

  const status = page.locator('.fb-mic-control [role="status"]');
  const before = await status.elementHandle();

  await page.getByRole('button', { name: 'Dictate' }).click();
  await expect(status).toHaveText('Listening');
  expect(await status.evaluate((node, old) => node === old, before)).toBe(true);
});
