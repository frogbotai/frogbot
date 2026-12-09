import { expect, type Page, test } from '@playwright/test';

import { prepareView } from './__helpers/viewShots';
import { timezoneId } from './fixtures/crm/shared';

type Doc = Record<string, unknown> & { id: number | string };

const stamp = () => `${Date.now()}-${Math.round(Math.random() * 1e6)}`;
const viewKey = '/api/payload-preferences/collection-tasks-view-list';

test.beforeEach(async ({ page }) => {
  for (const key of ['collection-tasks', 'collection-tasks-view-list']) {
    await page.request.delete(`/api/payload-preferences/${key}`);
  }
});

async function create(page: Page, data: Record<string, unknown>) {
  const response = await page.request.post('/api/tasks', { data });

  expect(response.ok()).toBe(true);

  return (await response.json()).doc as Doc;
}

async function stored(page: Page, id: number | string) {
  return (await (await page.request.get(`/api/tasks/${id}?depth=0`)).json()) as Doc;
}

function cell(page: Page, title: string, column: string) {
  return page.locator('tbody tr', { hasText: title }).locator(`td.cell-${column}`);
}

async function openTasks(page: Page, search: string) {
  await prepareView(page);
  await page.goto(`/collections/tasks?search=${encodeURIComponent(search)}`);
}

test.describe('cell menus', () => {
  test.use({ timezoneId });

  test('Enter to open a select cell, then Enter again, keeps its value', async ({ page }) => {
    const name = `EnterKeep ${stamp()}`;
    const task = await create(page, { title: name, priority: 'high' });

    await openTasks(page, name);

    const priority = cell(page, name, 'priority');
    const menu = page.locator('.fb-option-menu');

    await priority.click();
    await expect(menu).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(priority).toBeFocused();

    await page.keyboard.press('Enter');
    await expect(menu).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(menu).toHaveCount(0);
    await expect(priority).toBeFocused();
    expect((await stored(page, task.id)).priority).toBe('high');
  });

  test('typing on a cell, then Enter on its current value, closes the menu', async ({ page }) => {
    const name = `TypeKeep ${stamp()}`;

    await create(page, { title: name, priority: 'high' });
    await openTasks(page, name);

    const priority = cell(page, name, 'priority');
    const menu = page.locator('.fb-option-menu');

    await priority.click();
    await page.keyboard.press('Escape');
    await expect(priority).toBeFocused();
    await page.keyboard.type('hi');
    await expect(menu).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(menu).toHaveCount(0);
    await expect(priority).toBeFocused();
  });

  test('Cmd or Ctrl and a click on a title that is not the first column opens the record page', async ({
    page,
  }) => {
    const name = `CmdTitle ${stamp()}`;
    const task = await create(page, { title: name, priority: 'low', status: 'todo' });

    await page.request.post(viewKey, {
      data: {
        value: {
          columns: [
            { accessor: 'status', active: true },
            { accessor: 'title', active: true },
            { accessor: 'priority', active: true },
          ],
        },
      },
    });

    await openTasks(page, name);

    const headers = await page
      .locator('.fb-list-grid thead th')
      .evaluateAll((cells) => cells.map((th) => th.id));

    expect(headers.indexOf('heading-status')).toBeLessThan(headers.indexOf('heading-title'));

    const popup = page.context().waitForEvent('page');

    await cell(page, name, 'title')
      .getByText(name)
      .click({ modifiers: ['ControlOrMeta'] });

    const opened = await popup;

    await expect(opened).toHaveURL(new RegExp(`/collections/tasks/${task.id}$`));
    await expect(page.locator('.fb-record-panel')).toHaveCount(0);
    await opened.close();
  });
});

test.describe('cell menus east of UTC+12', () => {
  test.use({ timezoneId: 'Pacific/Auckland' });

  test('"Tomorrow" in a due date cell stores tomorrow, and the menu checks it', async ({
    page,
  }) => {
    const name = `Tomorrow ${stamp()}`;
    const task = await create(page, { title: name });

    await openTasks(page, name);

    const tomorrow = await page.evaluate(() => {
      const now = new Date();
      const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      const pad = (value: number) => String(value).padStart(2, '0');

      return {
        date: day.getDate(),
        stored: `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}T12:00:00.000Z`,
      };
    });

    const due = cell(page, name, 'dueDate');
    const dateMenu = page.locator('.fb-date-menu');

    await due.click();
    await dateMenu.getByRole('button', { name: 'Tomorrow' }).click();
    await expect(dateMenu).toHaveCount(0);
    await expect
      .poll(async () => String((await stored(page, task.id)).dueDate))
      .toBe(tomorrow.stored);

    await page.reload();
    await cell(page, name, 'dueDate').click();

    await expect(dateMenu.locator('.fb-date-menu__day[aria-pressed="true"]')).toHaveText(
      String(tomorrow.date),
    );
  });
});
