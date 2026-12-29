import { expect, test } from '@playwright/test';

import { usersSlug } from './fixtures/question/shared';

let seeded: { userId: number | string };

test.beforeEach(async ({ page }) => {
  const seededResponse = await page.request.post('/api/browser/costs');

  expect(seededResponse.ok()).toBe(true);

  seeded = await seededResponse.json();
});

test.afterEach(async ({ page }) => {
  expect((await page.request.delete('/api/browser/costs')).ok()).toBe(true);
});

test("a user's Monthly Budget saves a money amount, shows it in the List, and clears", async ({
  page,
}) => {
  const userPath = `/collections/${usersSlug}/${seeded.userId}`;
  const listPath = `/collections/${usersSlug}?columns=${encodeURIComponent('["email","monthlyBudget"]')}`;
  const budgetField = page.locator('.money-field', { hasText: 'Monthly Budget (USD)' });
  const budget = page.locator('input[name="monthlyBudget"]');
  const listCell = page
    .getByRole('row')
    .filter({ has: page.locator(`a[href$="${userPath}"]`) })
    .locator('td.cell-monthlyBudget');

  const save = async () => {
    const saved = page.waitForResponse(
      (response) =>
        response.request().method() === 'PATCH' &&
        new URL(response.url()).pathname === `/api/${usersSlug}/${seeded.userId}`,
    );

    await page.getByRole('button', { name: 'Save', exact: true }).click();

    expect((await saved).ok()).toBe(true);
  };

  const storedBudget = async () => {
    const response = await page.request.get(`/api/${usersSlug}/${seeded.userId}`);

    return (await response.json()).monthlyBudget;
  };

  await page.goto(userPath);

  await expect(budgetField.locator('.money-field__currency')).toHaveText('$');
  await expect(page.getByText('Decimal amount')).toHaveCount(0);

  await budget.fill('12.5');
  await save();

  expect(await storedBudget()).toBe(12.5);

  await page.goto(listPath);

  await expect(listCell).toHaveText('$12.50');

  await page.goto(userPath);
  await budget.fill('');
  await save();

  expect(await storedBudget()).toBeNull();

  await page.goto(listPath);

  await expect(listCell).toHaveText('');
});
