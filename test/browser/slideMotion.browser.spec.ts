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

test('in RTL a hovered integration row slides left and stays inside the picker', async ({
  page,
}) => {
  await load(
    page,
    `<div dir="rtl">
      <div class="frogbot-connections__picker" id="p" style="width: 320px">
        <button class="frogbot-connections__piece fb-slide-right-1" id="row" type="button"><span><strong>Slack</strong></span></button>
      </div>
    </div>`,
  );

  const rest = await rect(page, '#row');

  await page.locator('#row').hover();
  await settle(page, '#row');

  const clipLeft = await page
    .locator('#p')
    .evaluate((element) => element.getBoundingClientRect().left + element.clientLeft);

  const moved = await rect(page, '#row');

  expect(moved.left - rest.left, 'px moved on hover, negative is left').toBe(-4);
  expect(moved.left).toBeGreaterThanOrEqual(clipLeft);
});

for (const { name, markup, point } of [
  {
    name: 'a lifted button keeps the 4px band under it',
    markup:
      '<button class="fb-button fb-button--default fb-button--size-default fb-slide-up-1" id="c" type="button">Save</button>',
    point: (box: DOMRect) => ({ x: box.left + box.width / 2, y: box.bottom - 2 }),
  },
  {
    name: 'a row slid right keeps the 4px band it left',
    markup:
      '<div style="width: 240px"><button class="frogbot-settings-nav__item fb-slide-right-1" id="c" style="display: block; width: 100%" type="button">Account</button></div>',
    point: (box: DOMRect) => ({ x: box.left + 2, y: box.top + box.height / 2 }),
  },
  {
    name: 'a Payload dialog button keeps the 4px band under it',
    markup:
      '<div class="dialog__footer"><button class="btn btn--style-secondary" id="c" type="button">Cancel</button></div>',
    point: (box: DOMRect) => ({ x: box.left + box.width / 2, y: box.bottom - 2 }),
  },
]) {
  test(`hit testing: ${name}`, async ({ page }) => {
    await load(page, markup);

    const box = await page.locator('#c').evaluate((element) => element.getBoundingClientRect());
    const { x, y } = point(box);

    await page.mouse.move(x, y);
    await settle(page, '#c');

    expect(
      await page.locator('#c').evaluate((element) => getComputedStyle(element).transform),
    ).not.toBe('none');
    expect(
      await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.id, { x, y }),
      'the control still owns the point it slid away from',
    ).toBe('c');
  });

  test(`hover holds: ${name} and stays slid under a still pointer`, async ({ page }) => {
    await load(page, markup);

    const box = await page.locator('#c').evaluate((element) => element.getBoundingClientRect());
    const { x, y } = point(box);

    await page.mouse.move(x, y);

    await expect
      .poll(() => page.locator('#c').evaluate((element) => getComputedStyle(element).transform))
      .not.toBe('none');

    await settle(page, '#c');

    const samples = await page.locator('#c').evaluate(async (element) => {
      const values: string[] = [];

      for (let frame = 0; frame < 60; frame += 1) {
        values.push(getComputedStyle(element).transform);
        await new Promise(requestAnimationFrame);
      }

      return values;
    });

    expect(samples[0], 'slid once the pointer rests in the band').not.toBe('none');
    expect(new Set(samples), 'transform over 60 frames').toEqual(new Set([samples[0]]));
  });
}

const transform = (page: Page, selector: string) =>
  page.locator(selector).evaluate((element) => getComputedStyle(element).transform);

test('an open menu trigger holds its slid position with no transition, so the menu is placed once', async ({
  page,
}) => {
  await load(
    page,
    '<button aria-expanded="true" aria-haspopup="menu" class="fb-button fb-button--default fb-button--size-default fb-slide-up-1" data-state="open" id="t" type="button">Account</button>',
  );

  expect(await transform(page, '#t')).toBe('matrix(1, 0, 0, 1, 0, -4)');
  expect(
    await page.locator('#t').evaluate((element) => getComputedStyle(element).transitionDuration),
  ).toBe('0s');
});

test('a keyboard-highlighted menu row slides like a hovered one', async ({ page }) => {
  await load(
    page,
    '<div class="fb-dropdown-menu__item fb-slide-right-1" data-highlighted id="r" role="menuitem">Rename</div>',
  );

  await settle(page, '#r');

  expect(await transform(page, '#r')).toBe('matrix(1, 0, 0, 1, 4, 0)');
});

test('a hovered control that stays still grows no hit area', async ({ page }) => {
  await load(
    page,
    '<button class="fb-button fb-button--default fb-button--size-default fb-slide-up-1" disabled id="c" style="pointer-events: auto" type="button">Save</button>',
  );

  await page.locator('#c').hover();

  expect(await transform(page, '#c')).toBe('none');
  expect(
    await page.locator('#c').evaluate((element) => getComputedStyle(element, '::after').content),
  ).toBe('none');
});

test('a tap on a touch screen leaves the control in place', async ({ browser, browserName }) => {
  test.skip(browserName === 'firefox', 'Firefox has no mobile emulation');

  const context = await browser.newContext({ hasTouch: true, isMobile: true });
  const page = await context.newPage();

  await load(
    page,
    '<button class="fb-button fb-button--default fb-button--size-default fb-slide-up-1" id="c" type="button">Send</button>',
  );

  await page.locator('#c').tap();
  await settle(page, '#c');

  expect(await transform(page, '#c')).toBe('none');

  await context.close();
});

test('a menu trigger opened by a tap stays in place', async ({ browser, browserName }) => {
  test.skip(browserName === 'firefox', 'Firefox has no mobile emulation');

  const context = await browser.newContext({ hasTouch: true, isMobile: true });
  const page = await context.newPage();

  await load(
    page,
    '<button aria-expanded="true" aria-haspopup="menu" class="fb-button fb-button--default fb-button--size-default fb-slide-up-1" data-state="open" id="t" type="button">Account</button>',
  );

  expect(await transform(page, '#t')).toBe('none');

  await context.close();
});

for (const dir of ['ltr', 'rtl']) {
  test(`a hovered sidebar nav row stays inside the section that scrolls it (${dir})`, async ({
    page,
  }) => {
    await load(
      page,
      `<div dir="${dir}" style="width: 260px">
        <div class="fb-nav-section__scroll" id="s">
          <button class="fb-app-sidebar__item fb-slide-right-1" id="row" style="width: 100%" type="button">Users</button>
        </div>
      </div>`,
    );

    await page.locator('#row').hover();
    await settle(page, '#row');

    const clip = await page.locator('#s').evaluate((element) => {
      const box = element.getBoundingClientRect();
      const left = box.left + element.clientLeft;

      return { left, right: left + element.clientWidth };
    });

    const row = await rect(page, '#row');

    expect(row.left).toBeGreaterThanOrEqual(clip.left);
    expect(row.right).toBeLessThanOrEqual(clip.right);
  });
}
