import { expect, test } from '@playwright/test';

test('Drive reopens in the layout and panel tab the person last picked', async ({ page }) => {
  const name = `layout-note-${Date.now()}.txt`;
  const upload = await page.request.post('/api/files', {
    multipart: {
      file: { buffer: Buffer.from('hello'), mimeType: 'text/plain', name },
    },
  });

  expect(upload.ok(), await upload.text()).toBe(true);

  await page.request.delete('/api/payload-preferences/frogbot:drive');
  await page.goto('/drive');
  await page.getByRole('button', { name: 'Show as grid' }).click();
  await page.getByText(name, { exact: true }).first().click();

  const panel = page.getByRole('complementary', { name: 'Drive panel' });

  await panel.getByRole('tab', { name: 'Details' }).click();
  await page.reload();

  await expect(page.getByRole('button', { name: 'Show as list' })).toBeVisible();
  await expect(page.locator('.fb-drive__grid')).toBeVisible();

  await page.getByText(name, { exact: true }).first().click();

  await expect(panel.getByRole('tab', { name: 'Details' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
});
