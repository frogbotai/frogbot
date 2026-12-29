import { expect, type Page, test } from '@playwright/test';

import { prepareView } from './__helpers/viewShots';
import { timezoneId } from './fixtures/crm/shared';

test.use({ timezoneId });

const preferenceKeys = ['collection-deals', 'collection-deals-view-list'];

const header = (page: Page, column: string) =>
  page.locator(`.fb-list-grid .table thead th[id="heading-${column}"]`).first();

const handle = (page: Page, column: string) =>
  header(page, column).locator('.fb-list-grid__resize');

const width = async (page: Page, column: string) =>
  Math.round((await header(page, column).boundingBox())?.width ?? Number.NaN);

const style = (page: Page) => page.locator('.fb-list-grid > style');
const styleText = (page: Page) => style(page).evaluate((element) => element.textContent);

const rules = (page: Page) =>
  style(page).evaluate((element: HTMLStyleElement) => {
    const written = new CSSStyleSheet();
    const read = (sheet: CSSStyleSheet) => Array.from(sheet.cssRules, (rule) => rule.cssText);

    written.replaceSync(element.textContent);

    return { live: read(element.sheet!), written: read(written) };
  });

async function expectTextToMatchRules(page: Page, step: string) {
  await expect(async () => {
    const { live, written } = await rules(page);

    expect(live, step).toEqual(written);
  }).toPass({ timeout: 5000 });
}

const moveList = (page: Page) =>
  page
    .locator('.fb-list-grid')
    .evaluate((element) => element.parentElement!.insertBefore(element, element.nextSibling));

async function startDrag(page: Page, column: string, by: number) {
  const box = await handle(page, column).boundingBox();

  if (!box) throw new Error(`no resize handle on ${column}`);

  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;

  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + by, y, { steps: 5 });

  return { x, y };
}

test.beforeEach(async ({ page }) => {
  await prepareView(page);

  for (const key of preferenceKeys) await page.request.delete(`/api/payload-preferences/${key}`);

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/collections/deals?limit=10');
  await expect(page.locator('.fb-list-grid tbody tr')).toHaveCount(10);
  await expect(handle(page, 'company')).toBeAttached();
});

test.afterEach(async ({ page }) => {
  await page.goto('about:blank');

  for (const key of preferenceKeys) await page.request.delete(`/api/payload-preferences/${key}`);
});

test('a drag changes the rules and leaves the style text alone until it ends', async ({ page }) => {
  await expectTextToMatchRules(page, 'at rest');

  const before = await width(page, 'company');
  const text = await styleText(page);
  const { x, y } = await startDrag(page, 'company', 90);

  await expect.poll(() => width(page, 'company')).toBe(before + 90);
  expect(await styleText(page)).toBe(text);

  await page.mouse.move(x, y);
  await expect.poll(() => width(page, 'company')).toBe(before);
  await page.mouse.move(x + 60, y);
  await page.mouse.up();

  await expectTextToMatchRules(page, 'after the drag');
  await moveList(page);
  expect(await width(page, 'company')).toBe(before + 60);
});

test('the style text matches the rules however a resize ends', async ({ page }) => {
  const ends: Record<string, () => Promise<unknown>> = {
    'pointer cancel': () =>
      handle(page, 'company').dispatchEvent('pointercancel', { bubbles: true, pointerId: 1 }),
    'lost capture': () =>
      handle(page, 'company').evaluate((element) => element.releasePointerCapture(1)),
  };

  for (const [name, end] of Object.entries(ends)) {
    const before = await width(page, 'company');

    await startDrag(page, 'company', 40);
    await expect.poll(() => width(page, 'company')).toBe(before + 40);
    await end();
    await page.mouse.move(700, 600, { steps: 3 });
    await expectTextToMatchRules(page, name);
    await page.mouse.up();
    await moveList(page);
    expect(await width(page, 'company'), name).toBe(before + 40);
  }

  const dragged = await width(page, 'company');

  await handle(page, 'company').focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => width(page, 'company')).toBe(dragged + 16);
  await expectTextToMatchRules(page, 'arrow key');
  await moveList(page);
  expect(await width(page, 'company'), 'arrow key').toBe(dragged + 16);

  await handle(page, 'company').dblclick();
  await expect.poll(() => width(page, 'company')).not.toBe(dragged + 16);

  const fitted = await width(page, 'company');

  await expectTextToMatchRules(page, 'fit');
  await moveList(page);
  expect(await width(page, 'company'), 'fit').toBe(fitted);
});

test('Reset to default holds after the list moves on the page', async ({ page }) => {
  const before = await width(page, 'company');

  await startDrag(page, 'company', 80);
  await page.mouse.up();
  await expect.poll(() => width(page, 'company')).toBe(before + 80);

  await page.locator('.list-controls').getByRole('button', { name: 'More options' }).click();
  await page.getByRole('menuitem', { name: 'Reset to default' }).click();
  await expect.poll(() => width(page, 'company')).toBe(before);
  await expectTextToMatchRules(page, 'reset');
  await moveList(page);
  expect(await width(page, 'company')).toBe(before);
});
