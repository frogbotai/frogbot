import { expect, type Page, test } from '@playwright/test';

import { prepareView } from './__helpers/viewShots';
import { timezoneId } from './fixtures/crm/shared';

test.use({ timezoneId });

type Doc = { id: number; name: string };

async function create(page: Page, collection: string, data: Record<string, unknown>) {
  const response = await page.request.post(`/api/${collection}`, { data });

  expect(response.ok()).toBe(true);

  return ((await response.json()) as { doc: Doc }).doc;
}

const notes = (page: Page) => page.getByRole('textbox', { name: 'Notes' });
const mentionedIn = (page: Page) => page.locator('.field-type.join', { hasText: 'Mentioned in' });

test.beforeEach(async ({ page }) => {
  await prepareView(page);
  await page.setViewportSize({ width: 1440, height: 900 });
});

test('a company lists the deal whose notes mention it', async ({ page }) => {
  const stamp = Date.now();
  const company = await create(page, 'companies', { name: `Lumen${stamp}` });
  const deal = await create(page, 'deals', { name: `Renewal ${stamp}` });

  await page.goto(`/collections/deals/${deal.id}`);
  await notes(page).click();

  const searched = page.waitForResponse(
    (response) =>
      response.url().includes('/api/companies?') && response.url().includes(company.name),
  );

  await page.keyboard.type(`Call @${company.name}`);
  await searched;

  const option = page.locator('.fb-mention-menu__item', { hasText: company.name });

  await expect(option).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Enter');
  await expect(notes(page).locator('.fb-mention__name')).toHaveText(company.name);
  await page.keyboard.type(' about pricing');

  await expect(async () => {
    const saved = page.waitForResponse(
      (response) =>
        response.url().includes(`/api/deals/${deal.id}`) && response.request().method() === 'PATCH',
    );

    await page.getByRole('button', { name: 'Save', exact: true }).click();
    expect((await saved).ok()).toBe(true);

    const stored = await page.request.get(`/api/deals/${deal.id}?depth=0`);

    expect(JSON.stringify(await stored.json())).toContain('about pricing');
  }).toPass({ timeout: 10_000 });

  await page.goto(`/collections/companies/${company.id}`);

  const list = mentionedIn(page);

  await expect(list).toBeVisible();
  await expect(list).toContainText(deal.name);
  await expect(list).toContainText(`Call @${company.name} about pricing`);
});

test("a company doesn't list a mention once the chip is removed", async ({ page }) => {
  const stamp = Date.now();
  const company = await create(page, 'companies', { name: `Acme ${stamp}` });
  const chip = {
    chipId: `chip-${stamp}`,
    label: company.name,
    relationTo: 'companies',
    type: 'mention',
    value: company.id,
    version: 1,
  };

  const paragraph = (children: unknown[]) => ({
    root: {
      children: [
        {
          children,
          direction: null,
          format: '',
          indent: 0,
          textFormat: 0,
          type: 'paragraph',
          version: 1,
        },
      ],
      direction: null,
      format: '',
      indent: 0,
      type: 'root',
      version: 1,
    },
  });

  const deal = await create(page, 'deals', {
    name: `Expansion ${stamp}`,
    notes: paragraph([chip]),
  });

  await page.goto(`/collections/companies/${company.id}`);
  await expect(mentionedIn(page)).toContainText(deal.name);

  const updated = await page.request.patch(`/api/deals/${deal.id}`, {
    data: {
      notes: paragraph([
        {
          detail: 0,
          format: 0,
          mode: 'normal',
          style: '',
          text: 'No one',
          type: 'text',
          version: 1,
        },
      ]),
    },
  });

  expect(updated.ok()).toBe(true);
  await page.reload();
  await expect(mentionedIn(page)).not.toContainText(deal.name);
});
