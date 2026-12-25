import { expect, type Page, test } from '@playwright/test';

import { createRecord, removeRecords } from './__helpers/records';
import { prepareView } from './__helpers/viewShots';
import { timezoneId } from './fixtures/crm/shared';

test.use({ timezoneId });

test.afterEach(({ page }) => removeRecords(page));

const stamp = () => `${Date.now()}-${Math.round(Math.random() * 1e6)}`;

function cell(page: Page, title: string, column: string) {
  return page.locator('tbody tr', { hasText: title }).locator(`td.cell-${column}`);
}

async function openDeals(page: Page, search: string) {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await prepareView(page);
  await page.goto(`/collections/deals?search=${encodeURIComponent(search)}&groupBy=&sort=name`);
}

async function clipboard(page: Page) {
  return page.evaluate(() => navigator.clipboard.readText());
}

async function setClipboard(page: Page, text: string) {
  await page.evaluate((value) => navigator.clipboard.writeText(value), text);
}

async function focusFromAmount(page: Page, title: string) {
  const amount = cell(page, title, 'amount');

  await amount.click();
  await page.keyboard.press('Escape');
  await expect(amount).toBeFocused();
}

test('copies a truncated cell whole, then the next row, from the keyboard alone', async ({
  page,
}) => {
  const tag = stamp();
  const first = `/summer-offer-${tag}-landing-page-for-the-long-weekend-campaign`;
  const second = `/summer-offer-${tag}-thank-you-page-after-signing-up`;

  await createRecord(page, 'deals', { name: first, amount: 1, stage: 'lead' });
  await createRecord(page, 'deals', { name: second, amount: 2, stage: 'lead' });
  await openDeals(page, tag);

  await page.addStyleTag({
    content: '.fb-list-grid .cell-name { width: 90px; min-width: 90px; max-width: 90px; }',
  });

  const name = cell(page, first, 'name');

  await focusFromAmount(page, first);
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await expect(name).toBeFocused();
  expect(
    await name.evaluate((td) =>
      [td, ...td.querySelectorAll('*')].some((node) => node.scrollWidth > node.clientWidth),
    ),
  ).toBe(true);

  await page.keyboard.press('ControlOrMeta+c');
  await expect.poll(() => clipboard(page)).toBe(first);

  await page.keyboard.press('ArrowDown');
  await expect(cell(page, second, 'name')).toBeFocused();
  await page.keyboard.press('ControlOrMeta+c');
  await expect.poll(() => clipboard(page)).toBe(second);

  await expect(page.locator('.fb-cell-editor')).toHaveCount(0);
  await expect(page.locator('tbody tr[aria-current]')).toHaveCount(0);
  await expect(page.locator('tbody input[type="checkbox"]:checked')).toHaveCount(0);
});

test('copies a relationship label and a pill label, never an ID', async ({ page }) => {
  const tag = stamp();
  const company = `Copy Co ${tag}`;
  const deal = `Copy deal ${tag}`;
  const { id } = await createRecord(page, 'companies', { name: company });

  await createRecord(page, 'deals', { name: deal, amount: 3, company: id, stage: 'negotiation' });
  await openDeals(page, tag);
  await expect(cell(page, deal, 'company')).toContainText(company);

  await focusFromAmount(page, deal);
  await page.keyboard.press('ArrowLeft');
  await expect(cell(page, deal, 'stage')).toBeFocused();
  await page.keyboard.press('ControlOrMeta+c');
  await expect.poll(() => clipboard(page)).toBe('Negotiation');

  await page.keyboard.press('ArrowLeft');
  await expect(cell(page, deal, 'company')).toBeFocused();
  await page.keyboard.press('ControlOrMeta+c');
  await expect.poll(() => clipboard(page)).toBe(company);
});

test('leaves native copy alone in an active editor and in search', async ({ page }) => {
  const tag = stamp();
  const deal = `Native copy ${tag}`;

  await createRecord(page, 'deals', { name: deal, amount: 42, stage: 'lead' });
  await openDeals(page, tag);

  const amount = cell(page, deal, 'amount');

  await amount.click();
  await expect(amount.locator('.fb-cell-editor')).toHaveCount(1);
  await setClipboard(page, 'untouched');
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('ControlOrMeta+c');
  await expect.poll(() => clipboard(page)).toBe('42');
  await page.keyboard.press('Escape');
  await expect(amount).toBeFocused();

  const search = page.locator('#search-filter-input');

  await search.focus();
  await search.selectText();
  await page.keyboard.press('ControlOrMeta+c');
  await expect.poll(() => clipboard(page)).toBe(tag);
});
