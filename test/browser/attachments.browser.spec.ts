import { mkdir } from 'node:fs/promises';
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
const css = { admin: '', standalone: '' };

async function maybeCaptureShot(page: Page, filename: string) {
  const shotsDir = process.env.ATTACHMENTS_SHOTS_DIR;

  if (!shotsDir) return;

  await mkdir(shotsDir, { recursive: true });
  await page.locator('#g').screenshot({ path: path.join(shotsDir, filename) });
}

test.beforeAll(async () => {
  [js, css.admin, css.standalone] = await Promise.all([
    buildGallery(path.join(import.meta.dirname, 'fixtures', 'ui-parity', 'attachments.tsx')),
    stylesheet([...adminStack, fontsCss]),
    stylesheet([...standaloneStack, fontsCss]),
  ]);
});

async function attachComposerSamples(page: Page) {
  await page.evaluate(async () => {
    const sample = window.__attachmentSample!;
    const transfer = new DataTransfer();
    const imageBlob = await (await fetch(sample.image)).blob();

    transfer.items.add(new File([imageBlob], sample.name, { type: 'image/png' }));
    transfer.items.add(new File(['%PDF-1.7'], sample.pdf, { type: 'application/pdf' }));
    transfer.items.add(new File([sample.csv], 'sales.csv', { type: 'text/csv' }));

    transfer.items.add(
      new File([new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x00, 0x00])], 'blank.docx', {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      }),
    );

    const input = document.querySelector<HTMLInputElement>(
      '[data-section="composer"] input[type="file"]',
    )!;

    input.files = transfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });

  const composerCards = page.locator('[data-section="composer"] [data-testid="attachment-card"]');

  await expect(composerCards).toHaveCount(4);

  await page.evaluate(() => {
    const sample = window.__attachmentSample!;
    const clip = new DataTransfer();

    clip.setData('text/plain', sample.paste);

    const editor = document.querySelector<HTMLElement>(
      '[data-section="composer"] [contenteditable="true"]',
    )!;

    editor.dispatchEvent(
      new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: clip }),
    );
  });

  await expect(composerCards).toHaveCount(5);
}

for (const theme of ['light', 'dark'] as const) {
  for (const width of [820, 390] as const) {
    test(`Hybrid A sent attachments and composer polish (${theme}, ${width}px)`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 1400 });
      await renderGallery(page, { css: css.admin, js, theme, admin: true });

      const sentHybrid = page.locator('[data-section="sent-hybrid"]');

      await expect(sentHybrid.getByRole('img', { name: 'forecast.png' })).toBeVisible();
      await expect(sentHybrid.locator('[data-testid="attachment-card"]')).toHaveCount(3);

      const layout = await sentHybrid.evaluate((section) => {
        const message = section.querySelector('.fb-message__body--user')!.getBoundingClientRect();
        const images = section.querySelector('.fb-message__images')!.getBoundingClientRect();
        const img = section.querySelector('.fb-file-part__image')!.getBoundingClientRect();
        const files = section.querySelector('.fb-message__files')!.getBoundingClientRect();
        const bubble = section.querySelector('.fb-message__bubble')!.getBoundingClientRect();
        const content = getComputedStyle(section.querySelector('.fb-message__content--user')!);
        const bubbleStyle = getComputedStyle(section.querySelector('.fb-message__bubble')!);

        return {
          bubbleBg: bubbleStyle.backgroundColor,
          contentBg: content.backgroundColor,
          filesAboveBubble: files.bottom <= bubble.top + 1,
          imagesAboveFiles: images.bottom <= files.top + 1,
          rightAligned:
            Math.abs(img.right - message.right) <= 2 &&
            Math.abs(files.right - message.right) <= 2 &&
            Math.abs(bubble.right - message.right) <= 2,
        };
      });

      expect(layout.imagesAboveFiles).toBe(true);
      expect(layout.filesAboveBubble).toBe(true);
      expect(layout.rightAligned).toBe(true);
      expect(layout.contentBg).toBe('rgba(0, 0, 0, 0)');
      expect(layout.bubbleBg).not.toBe('rgba(0, 0, 0, 0)');

      const sentStates = page.locator('[data-section="sent-states"]');

      await expect(sentStates.locator('[data-state="loading"]')).toHaveCount(1);
      await expect(sentStates.locator('[data-state="unavailable"]')).toHaveCount(1);
      await expect(sentStates.locator('[data-state="unavailable"]')).toContainText('Unavailable');
      await expect(sentStates.getByRole('alert')).toHaveCount(0);
      await expect(sentStates.locator('.fb-message__bubble')).toHaveCount(0);

      const skeletonColors = await sentStates.evaluate((section) => {
        const card = getComputedStyle(section.querySelector('[data-state="loading"]')!);
        const bar = getComputedStyle(section.querySelector('.fb-attachment-card__skeleton-line')!);

        return { barBg: bar.backgroundColor, cardBg: card.backgroundColor };
      });

      expect(skeletonColors.barBg).not.toBe(skeletonColors.cardBg);
      expect(skeletonColors.barBg).not.toBe('rgba(0, 0, 0, 0)');

      await attachComposerSamples(page);

      const composerSection = page.locator('[data-section="composer"]');
      const blankDocx = composerSection.getByRole('group', { name: 'blank.docx, DOCX, ready' });

      await expect(blankDocx).toHaveAttribute('data-state', 'ready');
      await expect(blankDocx).toContainText('blank.docx');
      await expect(blankDocx.getByRole('button', { name: 'Open blank.docx' })).toBeVisible();

      const firstOpen = composerSection.getByRole('button', { name: 'Open forecast.png' });

      await page.keyboard.press('Tab');
      await firstOpen.focus();

      const metrics = await composerSection.evaluate(() => {
        const scroll = document
          .querySelector('[data-section="composer"] .fb-attachments__scroll')!
          .getBoundingClientRect();

        const firstCard = document
          .querySelector('[data-section="composer"] [data-testid="attachment-card"]')!
          .getBoundingClientRect();

        const frame = document.querySelector(
          '[data-section="composer"] .fb-attachment-card__frame',
        )!;

        const frameStyle = getComputedStyle(frame);

        const remove = document.querySelector<HTMLButtonElement>(
          '[data-section="composer"] .fb-attachment-card__remove',
        )!;

        const removeRect = remove.getBoundingClientRect();
        const hitBefore = getComputedStyle(remove, '::before');
        const outsidePoint = document.elementFromPoint(removeRect.left - 2, removeRect.top + 10);

        return {
          focusClearLeft: firstCard.left - scroll.left,
          focusClearTop: firstCard.top - scroll.top,
          frameOverflow: frameStyle.overflow,
          frameRadius: Number.parseFloat(frameStyle.borderTopLeftRadius),
          hitHeight: Number.parseFloat(hitBefore.height),
          hitOutsideTargetsRemove: outsidePoint === remove,
          hitWidth: Number.parseFloat(hitBefore.width),
          removeHeight: removeRect.height,
          removeWidth: removeRect.width,
        };
      });

      expect(metrics.frameOverflow).toBe('hidden');
      expect(metrics.frameRadius).toBeGreaterThan(0);
      expect(metrics.focusClearLeft).toBeGreaterThanOrEqual(4);
      expect(metrics.focusClearTop).toBeGreaterThanOrEqual(4);
      expect(metrics.removeWidth).toBeCloseTo(20, 0);
      expect(metrics.removeHeight).toBeCloseTo(20, 0);
      expect(metrics.hitWidth).toBeGreaterThanOrEqual(24);
      expect(metrics.hitHeight).toBeGreaterThanOrEqual(24);
      expect(metrics.hitOutsideTargetsRemove).toBe(true);

      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        width,
      );

      await maybeCaptureShot(
        page,
        `attachments-implemented-${theme}-${width === 390 ? '390' : 'desktop'}.png`,
      );
    });
  }
}

test('keyboard and pointer remove keeps focus out of document.body', async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 1200 });
  await renderGallery(page, { css: css.standalone, js, theme: 'light', admin: false });

  await attachComposerSamples(page);

  const composer = page.locator('[data-section="composer"]');
  const input = composer.locator('[contenteditable="true"]');

  await input.focus();
  await expect(input).toBeFocused();

  await composer.getByRole('button', { name: 'Remove blank.docx' }).click();
  await expect(input).toBeFocused();

  const firstRemove = composer.getByRole('button', { name: 'Remove forecast.png' });

  await firstRemove.focus();
  await page.keyboard.press('Enter');

  await expect(
    composer.getByRole('button', {
      name: 'Remove Regional sales forecast and assumptions – Q3 2026.pdf',
    }),
  ).toBeFocused();

  await page.keyboard.press('Enter');
  await expect(composer.getByRole('button', { name: 'Remove sales.csv' })).toBeFocused();

  await page.keyboard.press('Enter');
  await expect(composer.getByRole('button', { name: 'Remove Pasted text' })).toBeFocused();

  await page.keyboard.press('Enter');
  await expect(composer.locator('[data-testid="attachment-card"]')).toHaveCount(0);
  await expect(input).toBeFocused();
});
