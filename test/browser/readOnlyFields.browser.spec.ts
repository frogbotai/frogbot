import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { type Browser, type BrowserContext, expect, type Page, test } from '@playwright/test';

import { setAdminTheme } from './__helpers/adminTheme';
import { pressPayloadHotkey } from './__helpers/hotkey';
import { themes } from './__helpers/viewShots';
import { la, timezoneId } from './fixtures/crm/shared';

const shots = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  'test-results',
  'read-only-fields',
);

const widths = [1280, 375] as const;

type Doc = { id: number };

const deals: number[] = [];
const members: { context: BrowserContext; id: number }[] = [];

test.use({ timezoneId });

test.afterEach(async ({ page }) => {
  for (const id of deals.splice(0)) await page.request.delete(`/api/deals/${id}?trash=true`);

  for (const { context, id } of members.splice(0)) {
    await context.close();
    await page.request.delete(`/api/users/${id}`);
  }
});

function watchErrors(page: Page) {
  const errors: string[] = [];

  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });

  page.on('pageerror', (error) => errors.push(`page: ${error.message}`));

  page.on('response', (response) => {
    if (response.status() >= 400) errors.push(`response: ${response.status()} ${response.url()}`);
  });

  return errors;
}

async function created<T extends Doc>(response: Awaited<ReturnType<Page['request']['post']>>) {
  expect(response.ok(), await response.text()).toBe(true);

  return ((await response.json()) as { doc: T }).doc;
}

async function signInMember(page: Page, browser: Browser) {
  const email = `sam-${Date.now()}@example.com`;
  const user = await created(
    await page.request.post('/api/users', {
      data: { email, name: 'Sam Member', password: 'frogbot-test', roles: ['member'] },
    }),
  );

  const context = await browser.newContext({
    storageState: { cookies: [], origins: [] },
    timezoneId,
  });

  const member = await context.newPage();

  members.push({ context, id: user.id });

  const login = await member.request.post('/api/users/login', {
    data: { email, password: 'frogbot-test' },
  });

  expect(login.ok()).toBe(true);

  return { member, user };
}

async function firstId(page: Page, collection: string) {
  const response = await page.request.get(`/api/${collection}?limit=1&depth=0`);
  const { docs } = (await response.json()) as { docs: Doc[] };

  return docs[0].id;
}

const field = (page: Page, label: string) =>
  page
    .locator('.document-fields__main .field-type')
    .filter({ has: page.locator('.field-label', { hasText: new RegExp(`^${label}`) }) })
    .first();

test('a record the person may only view shows every field as dim text, not a greyed input', async ({
  browser,
  page,
}) => {
  test.setTimeout(120_000);

  const me = (await (await page.request.get('/api/users/me')).json()) as { user: Doc };
  const deal = await created(
    await page.request.post('/api/deals', {
      data: {
        name: 'Read-only spec deal',
        stage: 'won',
        company: await firstId(page, 'companies'),
        contact: await firstId(page, 'contacts'),
        amount: 48_000,
        closeDate: la(20, 12),
        owner: me.user.id,
      },
    }),
  );

  deals.push(deal.id);

  const { member } = await signInMember(page, browser);
  const errors = watchErrors(member);

  await member.goto(`/collections/deals/${deal.id}`);
  await expect(field(member, 'Name')).toBeVisible();

  for (const label of ['Name', 'Company', 'Contact', 'Stage', 'Amount', 'Close Date', 'Owner']) {
    const row = field(member, label);

    await expect(row, label).toHaveClass(/read-only/);
    await expect(row.locator('.fb-read-only__value'), label).toHaveCount(1);
    await expect(row.locator('input, textarea, select, .rs__control'), label).toHaveCount(0);
  }

  await expect(field(member, 'Name').locator('.fb-read-only__value')).toHaveText(
    'Read-only spec deal',
  );
  await expect(field(member, 'Stage').locator('.fb-option-pill--green')).toHaveText('Won');
  await expect(field(member, 'Amount').locator('.fb-read-only__value')).toHaveText('$48,000.00');
  await expect(field(member, 'Company').locator('a.fb-read-only__link')).toHaveCount(1);
  await expect(field(member, 'Owner').locator('a.fb-read-only__link')).toHaveText('Browser Tester');

  const colors = await member.evaluate(() => {
    const value = document.querySelector('.document-fields__main .fb-read-only__value');
    const probe = document.createElement('span');

    probe.style.color = 'var(--field-color-text-disabled)';
    document.body.append(probe);

    const result = {
      expected: getComputedStyle(probe).color,
      value: value ? getComputedStyle(value).color : '',
      border: value ? getComputedStyle(value).borderTopWidth : '',
    };

    probe.remove();

    return result;
  });

  expect(colors.value).toBe(colors.expected);
  expect(colors.border).toBe('0px');

  for (const theme of themes) {
    await setAdminTheme(member, theme);
    await member.emulateMedia({ colorScheme: theme });

    for (const width of widths) {
      await member.setViewportSize({ width, height: 1000 });
      await member.goto(`/collections/deals/${deal.id}`);
      await expect(field(member, 'Owner').locator('a.fb-read-only__link')).toBeVisible();

      await member.screenshot({
        animations: 'disabled',
        path: path.join(shots, `edit-${theme}-${width}.png`),
      });

      await member.goto(`/collections/deals?record=${deal.id}`);

      await expect(
        member.locator('.fb-record-panel-properties a.fb-read-only__link').first(),
      ).toBeVisible();

      await member.screenshot({
        animations: 'disabled',
        path: path.join(shots, `panel-${theme}-${width}.png`),
      });
    }
  }

  expect(errors).toEqual([]);
});

test('on their own record a person edits their fields and reads the one their access locks', async ({
  browser,
  page,
}) => {
  const { member, user } = await signInMember(page, browser);
  const deal = await created(
    await member.request.post('/api/deals', {
      data: { name: 'Member own deal', stage: 'lead', owner: user.id },
    }),
  );

  deals.push(deal.id);

  await member.goto(`/collections/deals/${deal.id}`);

  await expect(field(member, 'Name').locator('input')).toHaveValue('Member own deal');
  await expect(field(member, 'Name')).not.toHaveClass(/read-only/);
  await expect(field(member, 'Stage').locator('.rs__control')).toHaveCount(1);
  await expect(field(member, 'Owner')).toHaveClass(/read-only/);
  await expect(field(member, 'Owner').locator('.fb-read-only__value')).toHaveText('Sam Member');
  await expect(field(member, 'Owner').locator('input, .rs__control')).toHaveCount(0);

  await field(member, 'Name').locator('input').fill('Member own deal, renamed');
  await pressPayloadHotkey(member, 's');

  await expect
    .poll(async () => {
      const response = await member.request.get(`/api/deals/${deal.id}?depth=0`);
      const doc = (await response.json()) as { name: string; owner: number };

      return [doc.name, doc.owner];
    })
    .toEqual(['Member own deal, renamed', user.id]);
});
