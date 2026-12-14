import { expect, test } from '@playwright/test';

test.setTimeout(120_000);

const display = (selector: string) =>
  `getComputedStyle(document.querySelector(${JSON.stringify(selector)})).display`;

test("Payload's required fields note is hidden until an app sets --fb-required-fields-info", async ({
  page,
}) => {
  await page.goto('/collections/users/create');

  const note = page.locator('.required-fields-info');

  await expect(note).toBeAttached();
  await expect(note).toBeHidden();
  await expect(page.locator('.field-label .required').first()).toBeVisible();
  expect(await page.evaluate(display('.required-fields-info'))).toBe('none');

  const onForm = await page.addStyleTag({
    content: '.document-fields { --fb-required-fields-info: flex; }',
  });

  await expect(note).toBeVisible();
  expect(await page.evaluate(display('.required-fields-info'))).toBe('flex');

  await onForm.evaluate((style) => style.parentNode?.removeChild(style));
  await expect(note).toBeHidden();

  await page.addStyleTag({ content: ':root { --fb-required-fields-info: flex; }' });

  await expect(note).toBeVisible();
  expect(await page.evaluate(display('.required-fields-info'))).toBe('flex');
});
