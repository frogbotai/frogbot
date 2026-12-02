import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, type Page, test } from '@playwright/test';

const src = fileURLToPath(new URL('../../packages/ui/src/', import.meta.url));

async function load(page: Page, body: string) {
  const file = join(mkdtempSync(join(tmpdir(), 'slide-motion-')), 'page.html');

  writeFileSync(
    file,
    `<!doctype html><html><head>
      <link rel="stylesheet" href="file://${src}styles.css">
      <link rel="stylesheet" href="file://${src}admin/styles.css">
    </head><body style="padding: 40px">${body}</body></html>`,
  );

  await page.goto(`file://${file}`);
  await page.waitForLoadState('load');

  await page.evaluate(() =>
    document.body.insertAdjacentHTML('beforeend', '<i class="fb-slide-up-1" id="sentinel"></i>'),
  );

  await expect
    .poll(() =>
      page.locator('#sentinel').evaluate((element) => getComputedStyle(element).transitionDuration),
    )
    .toBe('0.2s');

  await page.locator('#sentinel').evaluate((element) => element.remove());
}

const rect = (page: Page, selector: string) =>
  page.locator(selector).evaluate((element) => {
    const box = element.getBoundingClientRect();

    return { top: box.top, left: box.left, right: box.right };
  });

const settle = (page: Page, selector: string) =>
  page
    .locator(selector)
    .evaluate((element) =>
      Promise.all(element.getAnimations().map((animation) => animation.finished)),
    );

async function chatTriggerShift(page: Page) {
  await load(
    page,
    `<div class="fb-chat-row-actions__row" style="height: 40px; width: 240px">
      <span class="fb-chat-row-actions__label">Chat</span>
      <button aria-label="Chat actions" class="fb-chat-row-actions__trigger fb-slide-up-1" id="t" type="button">...</button>
    </div>`,
  );

  await page.mouse.move(0, 0);
  await settle(page, '#t');
  const rest = await rect(page, '#t');

  await page.locator('#t').hover();
  await settle(page, '#t');

  return (await rect(page, '#t')).top - rest.top;
}

test('the chat row actions trigger lifts 4px on hover', async ({ page }) => {
  expect(await chatTriggerShift(page), 'px moved on hover, negative is up').toBe(-4);
});

test('the chat row actions trigger stays put under reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });

  expect(await chatTriggerShift(page), 'px moved on hover').toBe(0);
});

test('a disabled Payload popup row stays still, and an enabled one slides right', async ({
  page,
}) => {
  await load(
    page,
    `<div class="popup-button-list">
      <button aria-disabled="true" class="popup-button-list__button popup-button-list__disabled" id="off" role="menuitem" tabindex="-1" type="button">Duplicate</button>
      <button class="popup-button-list__button" id="on" role="menuitem" tabindex="-1" type="button">Delete</button>
    </div>`,
  );

  for (const [id, expected] of [
    ['#off', 'none'],
    ['#on', 'matrix(1, 0, 0, 1, 4, 0)'],
  ]) {
    await page.locator(id).hover();
    await settle(page, id);

    expect(
      await page.locator(id).evaluate((element) => getComputedStyle(element).transform),
      id,
    ).toBe(expected);
  }
});

test('a hovered integration row stays inside the picker that clips it', async ({ page }) => {
  await load(
    page,
    `<div class="frogbot-connections__picker" id="p" style="width: 320px">
      <button class="frogbot-connections__piece fb-slide-right-1" id="row" type="button"><span><strong>Slack</strong></span></button>
    </div>`,
  );

  await page.locator('#row').hover();
  await settle(page, '#row');

  const clipRight = await page
    .locator('#p')
    .evaluate(
      (element) => element.getBoundingClientRect().left + element.clientLeft + element.clientWidth,
    );

  expect((await rect(page, '#row')).right).toBeLessThanOrEqual(clipRight);
});

test('a hovered side panel back button stays inside the bar start that clips it', async ({
  page,
}) => {
  await load(
    page,
    `<div class="fb-side-panel-bar" style="width: 400px">
      <div class="fb-side-panel-bar__start" id="s">
        <button aria-label="Back to Tasks" class="fb-side-panel-bar__back fb-slide-left-1" id="b" type="button">
          <svg width="16" height="16" id="icon"></svg><span class="fb-side-panel-bar__back-label">Tasks</span>
        </button>
      </div>
      <div class="fb-side-panel-bar__end"></div>
    </div>`,
  );

  const clipLeft = await page
    .locator('#s')
    .evaluate((element) => element.getBoundingClientRect().left + element.clientLeft);

  const restLeft = (await rect(page, '#b')).left;

  await page.locator('#b').hover();
  await settle(page, '#b');

  expect((await rect(page, '#icon')).left).toBeGreaterThanOrEqual(clipLeft);
  expect((await rect(page, '#b')).left).toBeGreaterThanOrEqual(clipLeft);
  expect((await rect(page, '#b')).left).toBe(restLeft - 4);
});
