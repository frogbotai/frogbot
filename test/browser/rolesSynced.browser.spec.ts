import { expect, type Page, test } from '@playwright/test';

import { signedOut } from './__helpers/signIn';

const rolesField = (page: Page) =>
  page.locator('.field-type.select').filter({
    has: page.locator('.field-label', { hasText: /^Roles/ }),
  });

test('roles synced from Okta are read-only and say so; a hand-made account stays editable', async ({
  page,
}) => {
  const seeded = await page.request.post('/api/browser/seed');
  expect(seeded.ok(), await seeded.text()).toBe(true);
  const { synced, handMade } = (await seeded.json()) as { synced: number; handMade: number };

  await page.goto(`/collections/users/${synced}`);
  await expect(rolesField(page).first()).toHaveClass(/read-only/);
  await expect(rolesField(page).first().locator('.rs__control')).toHaveCount(0);
  const managedBy = page.locator('.field-type').filter({
    has: page.locator('.field-label', { hasText: 'Roles managed by' }),
  });

  await expect(managedBy.locator('.fb-read-only__value')).toHaveText('Okta');
  await expect(managedBy.locator('input')).toHaveCount(0);

  await page.goto(`/collections/users/${handMade}`);
  await expect(rolesField(page).first()).toBeVisible();
  await expect(rolesField(page).first()).not.toHaveClass(/read-only/);
  await expect(page.getByText('Roles managed by')).toHaveCount(0);
});

test.describe('the Okta sign-in button', () => {
  test.use({ storageState: signedOut });

  for (const colorScheme of ['light', 'dark'] as const) {
    test(`shows Okta's sunburst at 16px in ${colorScheme} mode`, async ({ page }, testInfo) => {
      await page.emulateMedia({ colorScheme });
      await page.goto('/login');

      const button = page.getByRole('link', { name: 'Continue with Okta' });
      const mark = button.locator('svg.lucide-brand-okta-icon');

      await expect(mark).toBeVisible();
      expect(await mark.boundingBox()).toMatchObject({ width: 16, height: 16 });
      expect(await mark.locator('path').getAttribute('d')).toMatch(/(z[^z]*){16}/i);

      const [textColor, markColor] = await Promise.all([
        button.evaluate((element) => getComputedStyle(element).color),
        mark.evaluate((element) => getComputedStyle(element).color),
      ]);

      expect(markColor).toBe(textColor);

      await testInfo.attach(`okta-${colorScheme}`, {
        body: await button.screenshot(),
        contentType: 'image/png',
      });
    });
  }
});
