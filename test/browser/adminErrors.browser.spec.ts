import { expect, type Page, test } from '@playwright/test';

import { pressPayloadHotkey } from './__helpers/hotkey';
import { signedOut, user } from './__helpers/signIn';

const toast = (page: Page) => page.locator('[data-sonner-toast]');

async function waitForHydratedForm(page: Page) {
  await page.waitForFunction(() => {
    const form = document.querySelector('form');

    return !!form && Object.keys(form).some((key) => key.startsWith('__reactProps$'));
  });
}

test.describe('signed out', () => {
  test.use({ storageState: signedOut });

  test('a wrong password shows the server’s message, not the status text', async ({ page }) => {
    await page.goto('/login');
    await waitForHydratedForm(page);
    await page.locator('input[name="email"]').fill(user.email);
    await page.locator('input[name="password"]').fill('not-the-password');
    await page.locator('button[type="submit"]').click();

    await expect(toast(page)).toContainText('The email or password provided is incorrect.');
    await expect(toast(page)).not.toContainText('Unauthorized');
  });
});

test('a duplicate email shows the field error and marks the email field', async ({ page }) => {
  await page.goto('/collections/users/create');
  await waitForHydratedForm(page);
  await page.locator('input[name="email"]').fill(user.email);
  await page.locator('input[name="password"]').fill('another-password-1');
  await page.locator('input[name="confirm-password"]').fill('another-password-1');
  await pressPayloadHotkey(page, 's');

  await expect(toast(page)).toContainText('The following field is invalid: email');
  await expect(toast(page)).not.toContainText('Bad Request');

  const field = page.locator('.field-type.email');

  await expect(field).toHaveClass(/\berror\b/);
  await expect(field).toContainText('A user with the given email is already registered.');
});
