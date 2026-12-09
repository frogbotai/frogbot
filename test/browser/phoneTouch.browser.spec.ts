import { expect, type Page, test } from '@playwright/test';

import { composerInput } from './__helpers/composer';
import { chatsSlug, tasksSlug } from './fixtures/question/shared';

test.setTimeout(120_000);

const phone = {
  viewport: { width: 390, height: 664 },
  deviceScaleFactor: 3,
  isMobile: true,
  hasTouch: true,
};

const smallFields = (page: Page) =>
  page.evaluate(() =>
    [
      ...document.querySelectorAll<HTMLElement>(
        'input:not([type="hidden"], [type="checkbox"], [type="radio"], [type="file"]), textarea, select, [contenteditable="true"]',
      ),
    ]
      .filter((field) => field.getBoundingClientRect().width > 0)
      .map((field) => ({
        field: `${field.tagName.toLowerCase()}.${field.className}`,
        size: parseFloat(getComputedStyle(field).fontSize),
      }))
      .filter(({ size }) => size < 16),
  );

test.describe('on a phone', () => {
  test.use(phone);

  test('the composer glow stays inside the composer and leaves the greeting tappable', async ({
    page,
  }) => {
    await page.goto(`/collections/${chatsSlug}/create`);
    await expect(composerInput(page)).toBeVisible();

    const { ring, glow, hit, scroll } = await page.evaluate(() => {
      const ringElement = document.querySelector('.fb-glow__ring')!;
      const box = ringElement.getBoundingClientRect();
      const before = getComputedStyle(ringElement, '::before');
      const title = document.querySelector('.fb-greeting__title')!.getBoundingClientRect();
      const target = document.elementFromPoint(
        title.x + title.width / 2,
        title.y + title.height / 2,
      );

      return {
        ring: { width: box.width, height: box.height },
        glow: { width: parseFloat(before.width), height: parseFloat(before.height) },
        hit: target?.closest('.fb-greeting__title') !== null,
        scroll: { height: document.scrollingElement!.scrollHeight, viewport: innerHeight },
      };
    });

    const side = Math.max(ring.width, ring.height) * 2;

    expect(glow.width, 'the spinning glow is about the composer’s size').toBeLessThanOrEqual(side);
    expect(glow.height, 'the spinning glow is about the composer’s size').toBeLessThanOrEqual(side);
    expect(hit, 'nothing covers the greeting').toBe(true);
    expect(scroll.height, 'the glow doesn’t make the page scroll').toBe(scroll.viewport);
  });

  test('every field is at least 16px so iOS doesn’t zoom in when it takes focus', async ({
    page,
  }) => {
    await page.goto(`/collections/${chatsSlug}/create`);
    await expect(composerInput(page)).toBeVisible();
    expect(await smallFields(page), 'chat').toEqual([]);

    await page.goto(`/collections/${tasksSlug}`);
    await page.getByRole('button', { exact: true, name: 'Search' }).click();
    await expect(page.locator('.search-input__input')).toBeVisible();
    expect(await smallFields(page), 'list').toEqual([]);

    await page.goto(`/collections/${tasksSlug}/create`);
    await expect(page.locator('.rs__control').first()).toBeVisible();
    expect(await smallFields(page), 'edit').toEqual([]);
  });
});

test('a mouse and keyboard keep the 14px composer text', async ({ page }) => {
  await page.goto(`/collections/${chatsSlug}/create`);
  await expect(composerInput(page)).toHaveCSS('font-size', '14px');
});
