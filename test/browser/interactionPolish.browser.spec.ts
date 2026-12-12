import { mkdirSync } from 'node:fs';
import path from 'node:path';

import { expect, type Locator, type Page, test } from '@playwright/test';

import {
  adminStack,
  buildGallery,
  fontsCss,
  renderGallery,
  standaloneStack,
  stylesheet,
} from './fixtures/ui-parity/build';

const shots = path.join(import.meta.dirname, '..', '.tmp', 'interaction-polish');

test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } });

let js = '';
const css = { admin: '', standalone: '' };

test.beforeAll(async () => {
  mkdirSync(shots, { recursive: true });

  [js, css.admin, css.standalone] = await Promise.all([
    buildGallery(path.join(import.meta.dirname, 'fixtures', 'ui-parity', 'interaction-polish.tsx')),
    stylesheet([...adminStack, fontsCss]),
    stylesheet([...standaloneStack, fontsCss]),
  ]);
});

type Host = keyof typeof css;

const render = (page: Page, host: Host, theme: 'light' | 'dark') =>
  renderGallery(page, { css: css[host], js, theme, admin: host === 'admin' });

const shoot = (page: Page, name: string) =>
  page.screenshot({ path: path.join(shots, `${name}.png`) });

const scrollbar = (element: Locator) =>
  element.evaluate((node) => {
    const style = getComputedStyle(node);
    const border = (side: string) =>
      Number.parseFloat(style.getPropertyValue(`border-${side}-width`));

    const box = node as HTMLElement;

    return {
      width: style.scrollbarWidth,
      color: style.scrollbarColor,
      horizontal: box.offsetHeight - box.clientHeight - border('top') - border('bottom'),
      vertical: box.offsetWidth - box.clientWidth - border('left') - border('right'),
      overflowsX: box.scrollWidth > box.clientWidth,
      overflowsY: box.scrollHeight > box.clientHeight,
    };
  });

const classicThickness = (page: Page) =>
  page.evaluate(() => {
    const probe = document.createElement('div');

    probe.style.cssText =
      'all: initial; position: absolute; top: -200px; width: 100px; height: 100px; overflow: scroll; scrollbar-width: auto; scrollbar-color: auto;';

    document.body.append(probe);
    const thickness = probe.offsetWidth - probe.clientWidth;

    probe.remove();

    return thickness;
  });

const board = (page: Page) => page.locator('.frog-board').first();
const column = (page: Page, label: string) =>
  page.locator('.frog-board__column').filter({ has: page.getByText(label, { exact: true }) });

const todoScroll = (page: Page) => column(page, 'To do').locator('.frog-board__column-scroll');

const columnState = async (page: Page) =>
  JSON.parse((await page.locator('[data-column-state]').textContent()) ?? '{}') as {
    collapsed: string[];
  };

for (const host of ['admin', 'standalone'] as const) {
  for (const theme of ['light', 'dark'] as const) {
    test.describe(`${host}, ${theme}`, () => {
      test.use({ viewport: { width: 1280, height: 800 } });

      test('the board and a long column scroll with a slim themed scrollbar', async ({ page }) => {
        await render(page, host, theme);
        const classic = await classicThickness(page);

        await shoot(page, `${host}-${theme}-board`);

        const across = await scrollbar(board(page));
        const down = await scrollbar(todoScroll(page));

        test.info().annotations.push({
          type: 'scrollbars',
          description: JSON.stringify({ classic, across, down }),
        });

        expect(across.overflowsX, 'the board is wider than the page').toBe(true);
        expect(down.overflowsY, '"To do" is taller than its column').toBe(true);

        for (const [name, bar, thickness] of [
          ['board (horizontal)', across, across.horizontal],
          ['column (vertical)', down, down.vertical],
        ] as const) {
          expect.soft(bar.width, `${name} scrollbar-width`).toBe('thin');
          expect.soft(bar.color, `${name} scrollbar-color`).not.toBe('auto');
          expect.soft(thickness, `${name} draws a scrollbar`).toBeGreaterThan(0);
          expect
            .soft(thickness, `${name} is slimmer than the browser default`)
            .toBeLessThan(classic);
        }

        const scroller = await todoScroll(page).boundingBox();

        await page.mouse.move(
          scroller!.x + scroller!.width / 2,
          scroller!.y + scroller!.height / 2,
        );

        await page.mouse.wheel(0, 400);

        await expect
          .poll(() => todoScroll(page).evaluate((node) => node.scrollTop))
          .toBeGreaterThan(0);

        await page.mouse.wheel(600, 0);
        await expect.poll(() => board(page).evaluate((node) => node.scrollLeft)).toBeGreaterThan(0);

        await shoot(page, `${host}-${theme}-board-scrolled`);
      });

      test('a column collapses from its header and reopens from its strip', async ({ page }) => {
        await render(page, host, theme);

        const header = column(page, 'To do').locator('.frog-board__column-header');
        const collapse = page.getByRole('button', { name: 'Collapse To do' });

        await expect(collapse).toHaveCSS('opacity', '0');

        await header.hover();
        await expect(collapse).toHaveCSS('opacity', '1');
        await expect(collapse).toHaveAttribute('aria-expanded', 'true');
        await shoot(page, `${host}-${theme}-collapse-hover`);

        await collapse.click();
        const expand = page.getByRole('button', { name: 'Expand To do' });

        await expect(expand).toBeVisible();
        await expect(expand).toBeFocused();
        await expect(expand).toHaveAttribute('aria-expanded', 'false');
        expect((await columnState(page)).collapsed).toEqual(['todo']);
        await expect(column(page, 'To do')).toHaveClass(/frog-board__column--collapsed/);
        await expect(page.getByRole('tooltip')).toBeHidden();
        await shoot(page, `${host}-${theme}-collapsed`);

        await expand.click();
        await expect(collapse).toBeVisible();
        await expect(collapse).toBeFocused();
        await expect(page.getByRole('tooltip')).toBeHidden();
        expect((await columnState(page)).collapsed).toEqual([]);

        await page.mouse.move(0, 0);
        await page.locator('#g').click({ position: { x: 2, y: 2 } });
        await collapse.focus();
        await page.keyboard.press('Shift+Tab');
        await page.keyboard.press('Tab');
        await expect(collapse).toBeFocused();
        await expect(collapse).toHaveCSS('opacity', '1');
        await shoot(page, `${host}-${theme}-collapse-focus`);

        await page.keyboard.press('Enter');
        await expect(expand).toBeFocused();
        expect((await columnState(page)).collapsed).toEqual(['todo']);

        await page.keyboard.press('Enter');
        await expect(collapse).toBeFocused();
        expect((await columnState(page)).collapsed).toEqual([]);
      });
    });
  }
}

test.describe('phone, 390px', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  for (const theme of ['light', 'dark'] as const) {
    test(`the board scrolls sideways and a column collapses and reopens, ${theme}`, async ({
      page,
    }) => {
      await render(page, 'admin', theme);
      await shoot(page, `phone-${theme}-board`);

      const across = await scrollbar(board(page));

      test.info().annotations.push({ type: 'scrollbars', description: JSON.stringify(across) });
      expect(across.overflowsX).toBe(true);
      expect.soft(across.width).toBe('thin');

      const collapse = page.getByRole('button', { name: 'Collapse Backlog' });

      await expect(collapse).toHaveCSS('opacity', '1');
      await collapse.tap();

      const expand = page
        .getByRole('toolbar', { name: 'Columns' })
        .getByRole('button', { name: /^Backlog/ });

      await expect(collapse).toBeHidden();
      expect((await columnState(page)).collapsed).toEqual(['backlog']);
      await expect(page.getByRole('tooltip')).toBeHidden();
      await shoot(page, `phone-${theme}-collapsed`);

      await expand.tap();
      await expect(collapse).toBeVisible();
      await expect(page.getByRole('tooltip')).toBeHidden();
      expect((await columnState(page)).collapsed).toEqual([]);
    });
  }
});

test.describe('Display column list', () => {
  let display = '';
  let displayCss = '';

  test.beforeAll(async () => {
    [display, displayCss] = await Promise.all([
      buildGallery(path.join(import.meta.dirname, 'fixtures', 'ui-parity', 'display-columns.tsx')),
      stylesheet([
        ...adminStack,
        path.join(
          import.meta.dirname,
          '..',
          '..',
          'packages',
          'ui',
          'src',
          'admin',
          'views',
          'controls',
          'ViewControls.css',
        ),
        fontsCss,
      ]),
    ]);
  });

  const renderMoving = async (page: Page, theme: 'light' | 'dark') => {
    await renderGallery(page, { css: displayCss, js: display, theme, admin: true });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.evaluate(() => document.head.querySelectorAll('style')[1]?.remove());
  };

  const settled = (page: Page) =>
    page.evaluate(async () => {
      const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));

      await frame();
      await frame();
      await Promise.all(document.getAnimations().map((animation) => animation.finished));
    });

  const order = async (page: Page) =>
    JSON.parse((await page.locator('[data-columns]').textContent()) ?? '[]') as string[];

  const grip = (page: Page, label: string) =>
    page.getByRole('button', { name: `Drag to reorder: ${label}` });

  for (const theme of ['light', 'dark'] as const) {
    test(`a column drags by its grip with a raised copy and an empty slot, ${theme}`, async ({
      page,
    }) => {
      await renderMoving(page, theme);
      expect(await order(page)).toEqual(['title', 'status', '-priority', 'due', '-owner']);

      await grip(page, 'Status').hover();
      await shoot(page, `display-${theme}-grip-hover`);

      const from = (await grip(page, 'Title').boundingBox())!;
      const to = (await page.getByText('Due date', { exact: true }).boundingBox())!;

      await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
      await page.mouse.down();
      await page.mouse.move(from.x + from.width / 2, to.y + to.height / 2, { steps: 12 });

      const overlay = page.locator('.fb-display__column--overlay');
      const placeholder = page.locator('.fb-display__column--placeholder');

      await expect(overlay).toBeVisible();
      await expect(overlay).toContainText('Title');
      await expect(placeholder).toHaveCount(1);

      const looks = await page.evaluate(() => {
        const copy = document.querySelector('.fb-display__column--overlay')!;
        const slot = document.querySelector('.fb-display__column--placeholder')!;
        const label = [...slot.querySelectorAll<HTMLElement>('*')].find((node) =>
          node.textContent?.trim().startsWith('Title'),
        );

        return {
          copyBackground: getComputedStyle(copy).backgroundColor,
          copyShadow: getComputedStyle(copy).boxShadow,
          slotLabelVisibility: label ? getComputedStyle(label).visibility : 'none',
          selection: getSelection()?.toString() ?? '',
        };
      });

      test.info().annotations.push({ type: 'drag', description: JSON.stringify(looks) });

      expect(looks.copyBackground, 'the raised copy is opaque').not.toMatch(
        /rgba\(.*, 0\)|transparent/,
      );

      expect(looks.copyShadow).not.toBe('none');
      expect(looks.slotLabelVisibility, 'the slot shows no second label').toBe('hidden');
      expect(looks.selection, 'dragging selects no text').toBe('');
      await settled(page);
      await shoot(page, `display-${theme}-dragging`);

      await page.mouse.up();
      await expect(overlay).toHaveCount(0);

      await expect
        .poll(() => order(page))
        .toEqual(['status', '-priority', 'due', 'title', '-owner']);

      expect(await page.evaluate(() => getSelection()?.toString() ?? '')).toBe('');
      await settled(page);
      await shoot(page, `display-${theme}-dropped`);
    });

    test(`a column moves by keyboard and toggles by click, ${theme}`, async ({ page }) => {
      await renderMoving(page, theme);

      await grip(page, 'Owner').focus();
      await shoot(page, `display-${theme}-grip-focus`);
      const status = page.getByRole('status');

      await page.keyboard.press('Space');
      await expect(status).toContainText('over droppable area owner');
      await settled(page);
      await page.keyboard.press('ArrowUp');
      await expect(status).toContainText('over droppable area due');
      await settled(page);
      await page.keyboard.press('ArrowUp');
      await expect(status).toContainText('over droppable area priority');
      await settled(page);
      await shoot(page, `display-${theme}-keyboard-dragging`);
      await page.keyboard.press('Space');

      await expect
        .poll(() => order(page))
        .toEqual(['title', 'status', '-owner', '-priority', 'due']);

      await page.getByText('Priority', { exact: true }).click();

      await expect
        .poll(() => order(page))
        .toEqual(['title', 'status', '-owner', 'priority', 'due']);
    });
  }

  test('a column drags by touch at 390px', async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
    });

    const page = await context.newPage();

    await renderMoving(page, 'light');

    const from = (await grip(page, 'Title').boundingBox())!;
    const to = (await page.getByText('Due date', { exact: true }).boundingBox())!;
    const cdp = await context.newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', y: number) =>
      cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchEnd' ? [] : [{ x: from.x + from.width / 2, y }],
      });

    await touch('touchStart', from.y + from.height / 2);
    await expect(page.locator('.fb-display__column--placeholder')).toHaveCount(1);

    for (let step = 1; step <= 10; step++) {
      await touch('touchMove', from.y + from.height / 2 + ((to.y - from.y) * step) / 10);
    }

    await expect(page.locator('.fb-display__column--overlay')).toBeVisible();
    await settled(page);
    await shoot(page, 'display-phone-dragging');
    await touch('touchEnd', to.y);

    await expect.poll(() => order(page)).toEqual(['status', '-priority', 'due', 'title', '-owner']);

    await context.close();
  });
});

test.describe('composer context chips', () => {
  let chips = '';

  test.beforeAll(async () => {
    chips = await buildGallery(
      path.join(import.meta.dirname, 'fixtures', 'ui-parity', 'context-chips.tsx'),
    );
  });

  const scenario = (page: Page, name: string) => page.locator(`[data-case="${name}"]`);

  const glow = (page: Page, name: string) =>
    scenario(page, name).evaluate((section) => ({
      filter: getComputedStyle(section.querySelector('.fb-composer__gradient')!).filter,
      ring: getComputedStyle(section.querySelector('.fb-glow__ring')!, '::before').backgroundImage,
    }));

  const expectGlow = async (page: Page, name: string) => {
    const { filter, ring } = await glow(page, name);

    expect(filter, `${name} keeps the glow`).toContain('drop-shadow');
    expect(ring, `${name} keeps the ring`).toContain('conic-gradient');
  };

  for (const host of ['admin', 'standalone'] as const) {
    for (const theme of ['light', 'dark'] as const) {
      test(`the open doc shows no chip even with a selection, custom context still does, ${host}, ${theme}`, async ({
        page,
      }) => {
        await page.setViewportSize({ width: 1280, height: 800 });
        await renderGallery(page, { css: css[host], js: chips, theme, admin: host === 'admin' });

        await expect(scenario(page, 'open-doc').locator('.fb-composer__gradient')).toBeVisible();

        await expect(scenario(page, 'open-doc').getByRole('list', { name: 'Context' })).toHaveCount(
          0,
        );

        await expectGlow(page, 'open-doc');

        await expect(
          scenario(page, 'open-doc-selection').getByRole('list', { name: 'Context' }),
        ).toHaveCount(0);

        await expectGlow(page, 'open-doc-selection');

        const custom = scenario(page, 'custom').getByRole('listitem');

        await expect(custom).toHaveCount(2);
        await expect(custom.nth(0)).toHaveText('Acme Corp');

        await expect(custom.nth(1)).toHaveText(
          /^Call notes · “They want SSO before the pilot and a sec…”$/,
        );

        await expect(scenario(page, 'custom')).not.toContainText('Q3 launch plan.docx');
        await shoot(page, `chips-${host}-${theme}`);

        await scenario(page, 'custom').getByRole('button', { name: 'Remove Acme Corp' }).click();
        await expect(custom).toHaveText([/^Call notes/]);
        await scenario(page, 'custom').getByRole('button', { name: 'Remove Call notes' }).click();

        await expect(scenario(page, 'custom').getByRole('list', { name: 'Context' })).toHaveCount(
          0,
        );

        await expectGlow(page, 'custom');
        await shoot(page, `chips-${host}-${theme}-removed`);
      });
    }
  }

  test('selected and custom chips leave Send clear at 390px', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await renderGallery(page, { css: css.admin, js: chips, theme: 'light', admin: true });
    await expect(scenario(page, 'custom').getByRole('listitem')).toHaveCount(2);
    await expectGlow(page, 'open-doc');

    const fit = await page.evaluate(() => ({
      pageScrolls: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      overlaps: [...document.querySelectorAll<HTMLElement>('[data-case]')].flatMap((section) => {
        const panel = section.querySelector('.fb-composer__panel')!.getBoundingClientRect();
        const end = section.querySelector('.fb-composer__end')!.getBoundingClientRect();

        return [...section.querySelectorAll<HTMLElement>('.fb-context-chips__chip')]
          .filter((chip) => {
            const box = chip.getBoundingClientRect();

            return box.right > Math.min(panel.right, end.left);
          })
          .map((chip) => {
            const box = chip.getBoundingClientRect();

            return `${section.dataset.case}: "${chip.textContent}" ends at ${Math.round(box.right)}, send at ${Math.round(end.left)}, panel ends at ${Math.round(panel.right)}`;
          });
      }),
    }));

    expect(fit).toEqual({ pageScrolls: false, overlaps: [] });
    await shoot(page, 'chips-phone-light');
    await scenario(page, 'custom').getByRole('button', { name: 'Remove Call notes' }).click();
    await expect(scenario(page, 'custom').getByRole('listitem')).toHaveText(['Acme Corp']);
  });
});
