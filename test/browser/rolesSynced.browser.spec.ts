import { expect, type Page, test } from '@playwright/test';

const rolesField = (page: Page) =>
  page.locator('.field-type.select').filter({
    has: page.locator('label', { hasText: /^Roles/ }),
  });

test('roles synced from Okta are read-only and say so; a hand-made account stays editable', async ({
  page,
}) => {
  const seeded = await page.request.post('/api/browser/seed');
  expect(seeded.ok(), await seeded.text()).toBe(true);
  const { synced, handMade } = (await seeded.json()) as { synced: number; handMade: number };

  await page.goto(`/collections/users/${synced}`);
  await expect(rolesField(page).first()).toHaveClass(/read-only/);
  const managedBy = page.locator('.field-type').filter({
    has: page.locator('label', { hasText: 'Roles managed by' }),
  });

  await expect(managedBy.locator('input')).toHaveValue('Okta');
  await expect(managedBy.locator('input')).not.toBeEditable();

  await page.goto(`/collections/users/${handMade}`);
  await expect(rolesField(page).first()).toBeVisible();
  await expect(rolesField(page).first()).not.toHaveClass(/read-only/);
  await expect(page.getByText('Roles managed by')).toHaveCount(0);
});
