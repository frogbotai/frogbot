import path from 'node:path';

import { expect, type Page, test } from '@playwright/test';

import {
  buildWithoutPayload,
  fontsCss,
  renderGallery,
  standaloneStack,
  stylesheet,
} from './fixtures/ui-parity/build';

let js = '';
let css = '';

test.beforeAll(async () => {
  [js, css] = await Promise.all([
    buildWithoutPayload(path.join(import.meta.dirname, 'fixtures', 'ui-parity', 'nav-page.tsx')),
    stylesheet([...standaloneStack, fontsCss]),
  ]);
});

test.use({
  launchOptions: {
    args: ['--disable-features=OverlayScrollbar,OverlayScrollbars'],
    ignoreDefaultArgs: ['--hide-scrollbars'],
  },
  viewport: { width: 1100, height: 700 },
});

const shell = (page: Page) => page.locator('.fb-nav-shell');
const focused = (page: Page) =>
  page.evaluate(() => {
    const element = document.activeElement as HTMLElement;

    return element.getAttribute('aria-label') ?? element.textContent?.trim() ?? '';
  });

const open = async (page: Page) => {
  await renderGallery(page, { css, js, theme: 'light', admin: false });
  await expect(shell(page)).toHaveAttribute('data-nav-hydrated', 'true');
};

test('the sidebar renders and collapses with no Payload code or CSS', async ({ page }) => {
  await open(page);

  await expect(shell(page)).toHaveAttribute('data-nav-state', 'desktop-nav-open');

  await page.getByRole('button', { name: 'Close sidebar' }).click();

  await expect(shell(page)).toHaveAttribute('data-nav-state', 'desktop-nav-closed');
  await expect(page.locator('#saved')).toHaveText('[["nav",{"open":false}]]');
});

test('dragging the sidebar edge writes the page width once, on release', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 700 });
  await open(page);

  const edge = page.getByRole('separator', { name: 'Resize navigation' });

  const widths = () =>
    shell(page).evaluate((element) => ({
      page: element.parentElement!.style.getPropertyValue('--frogbot-nav-open-width'),
      sidebar: Math.round(element.getBoundingClientRect().width),
    }));

  const start = (await widths()).sidebar;
  const box = (await edge.boundingBox())!;

  await page.mouse.move(box.x + 3, 300);
  await page.mouse.down();

  for (const by of [8, 16, 24]) {
    await page.mouse.move(box.x + 3 + by, 300);
    await expect.poll(async () => (await widths()).sidebar).toBeGreaterThan(start + by - 8);
    expect((await widths()).page).toBe(`${start}px`);
  }

  await page.mouse.up();

  await expect.poll(async () => (await widths()).page).not.toBe(`${start}px`);
  const end = await widths();

  expect(end.page).toBe(`${end.sidebar}px`);
  await expect(page.locator('#saved')).toHaveText(`[["nav",{"open":true,"width":${end.sidebar}}]]`);

  await edge.dblclick();

  await expect.poll(widths).toEqual({ page: '272px', sidebar: 272 });
});

test('the open sidebar works from the keyboard', async ({ page }) => {
  await open(page);

  const order = [];

  for (let index = 0; index < 10; index += 1) {
    await page.keyboard.press('Tab');
    order.push(await focused(page));
  }

  expect(order).toEqual([
    'Home',
    'Close sidebar',
    'Chat',
    'Providers',
    'Recents',
    'Tree frogs',
    'Pond survey',
    'Account',
    'Resize navigation',
    'After the nav',
  ]);

  await page.getByRole('link', { name: 'Pond survey' }).press('Enter');

  await expect(page.locator('#path')).toHaveText('/chat/2');
  await expect(page.getByRole('link', { name: 'Pond survey' })).toBeFocused();
  await expect(page.getByRole('link', { name: 'Pond survey' })).toHaveAttribute(
    'aria-current',
    'page',
  );

  await page.getByRole('button', { name: 'Recents' }).press('Enter');

  await expect(page.getByRole('button', { name: 'Recents' })).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  await expect(page.getByRole('link', { name: 'Pond survey' })).toBeHidden();

  await page.getByRole('button', { name: 'Account' }).press('Enter');
  await expect(page.getByRole('menu')).toBeVisible();
  await page.keyboard.press('Escape');

  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Account' })).toBeFocused();
});

test('the logo, links and buttons show where the keyboard is', async ({ page }) => {
  await open(page);

  for (const name of ['Close sidebar', 'Chat', 'Recents', 'Account']) {
    while ((await focused(page)) !== name) await page.keyboard.press('Tab');

    await expect(page.locator(':focus'), name).toHaveCSS('outline-style', 'solid');
  }

  await page.getByRole('button', { name: 'Close sidebar' }).press('Enter');

  while ((await focused(page)) !== 'Chat') await page.keyboard.press('Tab');

  await expect(page.locator(':focus')).toHaveCSS('outline-style', 'solid');
  await expect(page.locator(':focus')).toHaveCSS('outline-offset', '-2px');
});

test('below 768px the sidebar is a drawer that Escape closes', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await open(page);

  await expect(shell(page)).toHaveAttribute('data-nav-state', 'mobile-nav-closed');
  await expect(shell(page)).toBeHidden();

  await page.getByRole('button', { name: 'Open navigation' }).press('Enter');

  await expect(shell(page)).toHaveAttribute('data-nav-state', 'mobile-nav-open');
  await expect(shell(page)).toHaveCSS('position', 'fixed');
  await expect(page.locator('.fb-nav-backdrop')).toHaveCount(1);

  await page.keyboard.press('Escape');

  await expect(shell(page)).toHaveAttribute('data-nav-state', 'mobile-nav-closed');
  await expect(page.locator('.fb-nav-backdrop')).toHaveCount(0);
});

test.describe('narrow sidebar with classic scrollbars and long labels', () => {
  test.use({ viewport: { width: 1024, height: 360 } });

  test('scrolls only vertically with unclipped focus rings', async ({ page }) => {
    await renderGallery(page, {
      admin: false,
      attributes: ' data-nav-overflow="true"',
      css,
      js,
      theme: 'light',
    });

    await expect(shell(page)).toHaveAttribute('data-nav-hydrated', 'true');
    await expect(shell(page)).toHaveCSS('width', '240px');

    const nav = page.locator('.fb-app-sidebar__nav');
    const sectionScroll = page.locator('.fb-nav-section__scroll');

    const initial = await nav.evaluate((element: HTMLElement) => {
      const style = getComputedStyle(element);

      return {
        clientHeight: element.clientHeight,
        clientWidth: element.clientWidth,
        horizontalBar: element.offsetHeight - element.clientHeight,
        scrollHeight: element.scrollHeight,
        scrollWidth: element.scrollWidth,
        scrollbarColor: style.scrollbarColor,
        scrollbarWidth: style.scrollbarWidth,
        verticalBar: element.offsetWidth - element.clientWidth,
      };
    });

    expect(initial.scrollWidth).toBeLessThanOrEqual(initial.clientWidth);
    expect(initial.horizontalBar).toBe(0);
    expect(initial.scrollHeight).toBeGreaterThan(initial.clientHeight);
    expect(initial.verticalBar).toBeGreaterThan(0);
    expect(initial.scrollbarWidth).toBe('thin');
    expect(initial.scrollbarColor).not.toBe('auto');

    const sectionInitial = await sectionScroll.evaluate((element: HTMLElement) => ({
      clientWidth: element.clientWidth,
      horizontalBar: element.offsetHeight - element.clientHeight,
      scrollWidth: element.scrollWidth,
    }));

    expect(sectionInitial.scrollWidth).toBeLessThanOrEqual(sectionInitial.clientWidth);
    expect(sectionInitial.horizontalBar).toBe(0);

    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.evaluate(() => document.head.querySelectorAll('style')[1]?.remove());

    const firstItem = sectionScroll.locator('.fb-nav-item').first();

    await firstItem.hover();

    await page.evaluate(() =>
      Promise.all(document.getAnimations().map((animation) => animation.finished)),
    );

    for (const container of [nav, sectionScroll]) {
      const hovered = await container.evaluate((element: HTMLElement) => ({
        clientWidth: element.clientWidth,
        horizontalBar: element.offsetHeight - element.clientHeight,
        scrollWidth: element.scrollWidth,
      }));

      expect(hovered.scrollWidth).toBeLessThanOrEqual(hovered.clientWidth);
      expect(hovered.horizontalBar).toBe(0);
    }

    const toggle = page.locator('.fb-nav-section__toggle');

    await toggle.focus();
    await page.keyboard.press('Tab');
    await expect(firstItem).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(toggle).toBeFocused();

    for (const { keys, target } of [
      { keys: ['Tab', 'Shift+Tab'] as const, target: toggle },
      { keys: ['Shift+Tab', 'Tab'] as const, target: firstItem },
    ]) {
      await target.focus();
      await page.keyboard.press(keys[0]);
      await page.keyboard.press(keys[1]);

      await expect(target).toBeFocused();

      const ring = await target.evaluate((element) => {
        const clip = element.closest('.fb-app-sidebar__nav')!;
        const clipBox = clip.getBoundingClientRect();
        const box = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        const width = Number.parseFloat(style.outlineWidth);
        const offset = Number.parseFloat(style.outlineOffset);
        const expand = width + offset;
        const clipLeft = clipBox.left + clip.clientLeft;
        const clipTop = clipBox.top + clip.clientTop;

        return {
          bottom: box.bottom + expand,
          clipBottom: clipTop + clip.clientHeight,
          clipLeft,
          clipRight: clipLeft + clip.clientWidth,
          clipTop,
          left: box.left - expand,
          outlineStyle: style.outlineStyle,
          outlineWidth: width,
          right: box.right + expand,
          top: box.top - expand,
        };
      });

      expect(ring.outlineStyle).not.toBe('none');
      expect(ring.outlineWidth).toBeGreaterThan(0);
      expect(ring.left).toBeGreaterThanOrEqual(ring.clipLeft - 0.5);
      expect(ring.right).toBeLessThanOrEqual(ring.clipRight + 0.5);
      expect(ring.top).toBeGreaterThanOrEqual(ring.clipTop - 0.5);
      expect(ring.bottom).toBeLessThanOrEqual(ring.clipBottom + 0.5);
    }

    const navBox = (await nav.boundingBox())!;

    await page.mouse.move(navBox.x + navBox.width / 2, navBox.y + navBox.height / 2);
    await page.mouse.wheel(0, 240);

    await expect.poll(() => nav.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  });
});
