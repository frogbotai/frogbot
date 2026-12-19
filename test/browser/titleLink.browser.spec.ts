import { expect, type Page, test } from '@playwright/test';

import { prepareView } from './__helpers/viewShots';
import { timezoneId } from './fixtures/crm/shared';

test.use({ timezoneId });

const stamp = () => `${Date.now()}-${Math.round(Math.random() * 1e6)}`;

async function create(page: Page, collection: string, data: Record<string, unknown>) {
  const response = await page.request.post(`/api/${collection}`, { data });

  expect(response.ok()).toBe(true);

  return (await response.json()).doc as { id: number | string };
}

async function openTasks(page: Page, search: string, extra = '') {
  await prepareView(page);

  await page.goto(
    `/collections/tasks?search=${encodeURIComponent(search)}&columns=${encodeURIComponent(
      JSON.stringify(['status', 'title', 'deal']),
    )}${extra}`,
  );
}

const row = (page: Page, name: string) => page.locator('tbody tr', { hasText: name });

for (const [label, extra] of [
  ['a plain list', '&groupBy='],
  ['a grouped list', '&groupBy=status'],
] as const) {
  test(`a moved title is a real link in ${label}`, async ({ page }) => {
    const name = `Moved ${stamp()}`;
    const task = await create(page, 'tasks', { title: name, status: 'todo' });

    await openTasks(page, name, extra);

    const title = row(page, name).locator('td.cell-title');
    const link = title.getByRole('link', { name });
    const href = new RegExp(`/collections/tasks/${task.id}$`);

    await expect(row(page, name).locator('td').nth(1)).not.toHaveClass(/cell-title/);
    await expect(link).toHaveAttribute('href', href);

    await row(page, name).getByRole('checkbox').first().check();
    const before = page.url();

    for (const click of [
      () => link.click({ button: 'middle' }),
      () => link.click({ modifiers: ['ControlOrMeta'] }),
    ]) {
      const [tab] = await Promise.all([page.context().waitForEvent('page'), click()]);

      await expect(tab).toHaveURL(href);
      await tab.close();
      expect(page.context().pages()).toHaveLength(1);
      expect(page.url()).toBe(before);
      await expect(row(page, name).getByRole('checkbox').first()).toBeChecked();
    }

    await link.click();
    await expect(page).toHaveURL(new RegExp(`[?&]record=${task.id}`));
    await expect(page.locator('.fb-record-panel')).toBeVisible();
  });
}
