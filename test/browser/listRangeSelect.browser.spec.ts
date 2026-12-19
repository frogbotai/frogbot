import { expect, type Page, test } from '@playwright/test';

import { timesheetsSlug } from './fixtures/question/shared';

let problems: string[];

test.use({ viewport: { height: 800, width: 1280 } });

test.beforeEach(async ({ page }) => {
  problems = [];
  page.on('pageerror', (error) => problems.push(error.message));

  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(message.text());
  });

  await page.route('**/favicon.ico', (route) => route.fulfill({ status: 204 }));
  expect((await page.request.post('/api/browser/reset')).ok()).toBe(true);

  for (const title of ['One', 'Two', 'Three', 'Four', 'Five', 'Six']) {
    const response = await page.request.post(`/api/${timesheetsSlug}?draft=true`, {
      data: { title },
    });

    expect(response.ok(), await response.text()).toBe(true);
  }

  await page.goto(`/collections/${timesheetsSlug}/list`);
  await expect(rows(page)).toHaveCount(6);
});

test.afterEach(() => {
  expect(problems).toEqual([]);
});

const rows = (page: Page) => page.locator('main.collection-view tbody tr');

const box = (page: Page, index: number) =>
  rows(page).nth(index).locator('.cell-_select input[type="checkbox"]');

async function expectChecked(page: Page, checked: number[]) {
  for (let index = 0; index < 6; index += 1) {
    if (checked.includes(index)) await expect(box(page, index)).toBeChecked();
    else await expect(box(page, index)).not.toBeChecked();
  }

  if (checked.length) {
    await expect(page.getByRole('toolbar', { name: `${checked.length} selected` })).toBeVisible();
  } else {
    await expect(page.locator('.fb-bulk-selection')).toHaveCount(0);
  }
}

test('Shift-click checks from the anchor in either direction and keeps picks outside it', async ({
  page,
}) => {
  await box(page, 0).click();
  await box(page, 5).click();
  await box(page, 2).click({ modifiers: ['Shift'] });

  await expectChecked(page, [0, 2, 3, 4, 5]);

  await box(page, 1).click();
  await box(page, 3).click({ modifiers: ['Shift'] });

  await expectChecked(page, [0, 1, 2, 3, 4, 5]);
});

test('Shift-click after select-all unchecks the range from an unchecked anchor', async ({
  page,
}) => {
  await page.locator('main.collection-view thead input[type="checkbox"]').click();
  await expectChecked(page, [0, 1, 2, 3, 4, 5]);

  await box(page, 4).click();
  await box(page, 1).click({ modifiers: ['Shift'] });

  await expectChecked(page, [0, 5]);
});

test('Ctrl- and Meta-click toggle one row', async ({ page }) => {
  await box(page, 1).click({ modifiers: ['ControlOrMeta'] });
  await box(page, 3).click({ modifiers: ['ControlOrMeta'] });

  await expectChecked(page, [1, 3]);
});

test('Shift-click with no anchor, or after clearing, toggles only that row', async ({ page }) => {
  await box(page, 3).click({ modifiers: ['Shift'] });
  await expectChecked(page, [3]);

  await page.keyboard.press('Escape');
  await expectChecked(page, []);

  await box(page, 1).click({ modifiers: ['Shift'] });
  await expectChecked(page, [1]);

  await box(page, 4).click({ modifiers: ['Shift'] });
  await expectChecked(page, [1, 2, 3, 4]);
});

test('Space toggles one row and Shift+Space checks the range after arrow keys', async ({
  page,
}) => {
  await box(page, 1).focus();
  await page.keyboard.press('Space');
  await expectChecked(page, [1]);

  for (let step = 0; step < 3; step += 1) await page.keyboard.press('ArrowDown');

  await expect(box(page, 4)).toBeFocused();
  await page.keyboard.press('Shift+Space');

  await expectChecked(page, [1, 2, 3, 4]);
  await expect(box(page, 4)).toBeFocused();
  await expect(page).toHaveURL(new RegExp(`/collections/${timesheetsSlug}/list`));
});
