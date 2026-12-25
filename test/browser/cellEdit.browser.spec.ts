import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, type Locator, type Page, test } from '@playwright/test';

import { setAdminTheme } from './__helpers/adminTheme';
import { prepareView, themes, viewports } from './__helpers/viewShots';
import { timezoneId } from './fixtures/crm/shared';

test.use({ timezoneId });

const shots = path.join(path.dirname(fileURLToPath(import.meta.url)), 'test-results', 'crm-views');

type Doc = Record<string, unknown> & { id: number | string };

const stamp = () => `${Date.now()}-${Math.round(Math.random() * 1e6)}`;

async function create(page: Page, collection: string, data: Record<string, unknown>) {
  const response = await page.request.post(`/api/${collection}`, { data });

  expect(response.ok()).toBe(true);

  return (await response.json()).doc as Doc;
}

async function stored(page: Page, collection: string, id: number | string) {
  const response = await page.request.get(`/api/${collection}/${id}?depth=0`);

  return (await response.json()) as Doc;
}

function cell(page: Page, title: string, column: string) {
  return page.locator('tbody tr', { hasText: title }).locator(`td.cell-${column}`);
}

function menu(page: Page) {
  return page.locator('.fb-option-menu');
}

function editor(target: Locator) {
  return target.locator('.fb-cell-editor');
}

function patches(page: Page) {
  const sent: string[] = [];

  page.on('request', (request) => {
    if (request.method() === 'PATCH' && new URL(request.url()).pathname.startsWith('/api/')) {
      sent.push(request.url());
    }
  });

  return sent;
}

const phoneTableKeys = ['collection-deals-view-list', 'collection-tasks-view-list'];

async function phoneTable(page: Page, collection: 'deals' | 'tasks') {
  await page.request.post(`/api/payload-preferences/collection-${collection}-view-list`, {
    data: { value: { phoneLayout: 'table' } },
  });
}

test.afterEach(async ({ page }) => {
  for (const key of phoneTableKeys) await page.request.delete(`/api/payload-preferences/${key}`);
});

async function openDeals(page: Page, search: string) {
  await prepareView(page);
  await page.goto(`/collections/deals?search=${encodeURIComponent(search)}&groupBy=`);
}

async function openTasks(page: Page, search: string) {
  await prepareView(page);
  await page.goto(`/collections/tasks?search=${encodeURIComponent(search)}`);
}

test('edits money, select, date and relationship cells, and Esc restores', async ({ page }) => {
  const name = `Cells ${stamp()}`;
  const company = await create(page, 'companies', { name: `Acme ${stamp()}` });
  const deal = await create(page, 'deals', { name, amount: 1000, stage: 'lead' });

  await openDeals(page, name);

  const amount = cell(page, name, 'amount');

  await amount.click();
  await expect(editor(amount).locator('input')).toBeFocused();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('2500');
  await page.keyboard.press('Enter');

  await expect(editor(amount)).toHaveCount(0);
  await expect(amount).toBeFocused();
  await expect.poll(async () => (await stored(page, 'deals', deal.id)).amount).toBe(2500);
  await expect(amount).toContainText('$2,500.00');

  const sent = patches(page);

  await amount.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('9');
  await page.keyboard.press('Escape');

  await expect(editor(amount)).toHaveCount(0);
  await expect(amount).toContainText('$2,500.00');
  expect(sent).toEqual([]);

  const stage = cell(page, name, 'stage');

  await stage.click();

  await expect(menu(page).getByRole('option', { name: 'Lead' })).toHaveAttribute(
    'aria-selected',
    'true',
  );

  await page.keyboard.type('Won');
  await expect(menu(page).getByRole('option')).toHaveText(['Won']);
  await page.keyboard.press('Enter');
  await expect(stage).toBeFocused();

  await expect.poll(async () => (await stored(page, 'deals', deal.id)).stage).toBe('won');
  await expect(stage).toContainText('Won');

  const closeDate = cell(page, name, 'closeDate');

  await closeDate.click();
  await expect(page.locator('.fb-date-menu')).toBeVisible();
  await page.keyboard.type('jun 20 2026');
  await page.keyboard.press('Enter');
  await expect(page.locator('.fb-date-menu')).toHaveCount(0);

  await expect
    .poll(async () => String((await stored(page, 'deals', deal.id)).closeDate))
    .toBe('2026-06-20T12:00:00.000Z');
  await expect(closeDate).toContainText(
    new Date().getFullYear() === 2026 ? 'Jun 20' : 'Jun 20, 2026',
  );

  const relation = cell(page, name, 'company');

  await relation.click();
  await page.keyboard.type(String(company.name));
  await expect(menu(page).getByRole('option').first()).toHaveText(String(company.name));
  await page.keyboard.press('Enter');

  await expect.poll(async () => (await stored(page, 'deals', deal.id)).company).toBe(company.id);
  await expect(relation).toContainText(String(company.name));
});

test('typing starts an edit, Tab saves and moves on, wrapping to the next row', async ({
  page,
}) => {
  const tag = stamp();
  const first = await create(page, 'deals', { name: `Tab A ${tag}`, amount: 1, stage: 'lead' });
  const second = await create(page, 'deals', { name: `Tab B ${tag}`, amount: 2, stage: 'lead' });

  await openDeals(page, tag);

  const amount = cell(page, String(first.name), 'amount');

  await amount.click();
  await page.keyboard.press('Escape');
  await expect(amount).toBeFocused();

  await page.keyboard.press('7');
  await expect(editor(amount).locator('input')).toHaveValue('7');
  await page.keyboard.press('Tab');

  const closeDate = cell(page, String(first.name), 'closeDate');

  await expect(editor(closeDate)).toHaveCount(1);
  await expect.poll(async () => (await stored(page, 'deals', first.id)).amount).toBe(7);

  await page.keyboard.press('Shift+Tab');
  await expect(editor(amount)).toHaveCount(1);
  await page.keyboard.press('Escape');

  const owner = cell(page, String(first.name), 'owner');
  const rows = page.locator('tbody tr');
  const firstRow = rows.filter({ hasText: String(first.name) });
  const nextRow = rows.nth(
    (await rows.allInnerTexts()).findIndex((text) => text.includes(String(first.name))) + 1,
  );

  await owner.click();
  await expect(editor(owner)).toHaveCount(1);
  await page.keyboard.press('Tab');

  await expect(editor(firstRow.locator('td'))).toHaveCount(0);
  await expect(editor(nextRow.locator('td.cell-name'))).toHaveCount(1);
  await page.keyboard.press('Escape');

  expect((await stored(page, 'deals', second.id)).amount).toBe(2);
});

test('arrows move between cells and Enter starts an edit', async ({ page }) => {
  const name = `Arrows ${stamp()}`;

  await create(page, 'deals', { name, amount: 5, stage: 'lead' });
  await openDeals(page, name);

  const amount = cell(page, name, 'amount');

  await amount.click();
  await page.keyboard.press('Escape');
  await expect(amount).toBeFocused();

  await page.keyboard.press('ArrowLeft');
  await expect(cell(page, name, 'stage')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(cell(page, name, 'closeDate')).toBeFocused();

  await page.keyboard.press('Enter');
  await expect(editor(cell(page, name, 'closeDate'))).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(cell(page, name, 'closeDate')).toBeFocused();
});

test('a refused save rings the cell, shows the message under it, and Esc restores', async ({
  page,
}) => {
  const name = `Denied ${stamp()}`;
  const deal = await create(page, 'deals', { name, amount: 10, stage: 'lead' });

  await openDeals(page, name);

  await page.route(
    (url) => url.pathname === `/api/deals/${deal.id}`,
    (route) =>
      route.request().method() === 'PATCH'
        ? route.fulfill({
            contentType: 'application/json',
            json: {
              errors: [
                {
                  data: { errors: [{ message: 'Amount is too high.', path: 'amount' }] },
                  message: 'The following field is invalid: Amount',
                  name: 'ValidationError',
                },
              ],
            },
            status: 400,
          })
        : route.fallback(),
  );

  const amount = cell(page, name, 'amount');

  await amount.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('99');
  await page.keyboard.press('Enter');

  const message = page.locator('.fb-cell-popover[role="alert"]');

  await expect(message).toHaveText('Amount is too high.');
  await expect(amount).toHaveAttribute('data-cell-error', '');
  await expect(editor(amount).locator('input')).toHaveValue('99');
  await expect(editor(amount)).toHaveCSS('box-shadow', /rgb/);

  const cellBox = await amount.boundingBox();
  const messageBox = await message.boundingBox();

  expect(Math.abs((messageBox?.x ?? 0) - (cellBox?.x ?? 0))).toBeLessThan(2);
  expect(
    (messageBox?.y ?? 0) - ((cellBox?.y ?? 0) + (cellBox?.height ?? 0)),
  ).toBeGreaterThanOrEqual(0);
  await expect(page.locator('[data-sonner-toast]')).toHaveCount(0);

  await page.keyboard.press('Escape');
  await expect(editor(amount)).toHaveCount(0);
  await expect(message).toHaveCount(0);
  await expect(amount).toContainText('$10.00');
  expect((await stored(page, 'deals', deal.id)).amount).toBe(10);
});

test('offline, a cell says it is not saved and Retry saves once back online', async ({ page }) => {
  const name = `Offline ${stamp()}`;
  const deal = await create(page, 'deals', { name, amount: 10, stage: 'lead' });

  await openDeals(page, name);

  const amount = cell(page, name, 'amount');

  await amount.click();
  await expect(editor(amount).locator('input')).toBeFocused();
  await page.context().setOffline(true);

  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('42');
  await page.keyboard.press('Enter');

  const message = page.locator('.fb-cell-popover[role="alert"]');

  await expect(message).toContainText('Not saved — offline.');
  await expect(editor(amount).locator('input')).toHaveValue('42');

  await page.context().setOffline(false);
  await page.waitForFunction(() => navigator.onLine);
  await message.getByRole('button', { name: 'Retry' }).click();
  await expect.poll(async () => (await stored(page, 'deals', deal.id)).amount).toBe(42);
  await expect(message).toHaveCount(0);
});

test('a saving cell shows a spinner at its right edge until the rows refresh', async ({ page }) => {
  const name = `Spinner ${stamp()}`;

  await create(page, 'deals', { name, amount: 10, stage: 'lead' });
  await openDeals(page, name);

  let release = () => undefined as void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });

  await page.route(
    (url) => url.pathname.startsWith('/collections/deals'),
    async (route) => {
      if (route.request().headers().rsc === '1') await held;
      await route.fallback();
    },
  );

  const amount = cell(page, name, 'amount');

  await amount.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('11');
  await page.keyboard.press('Enter');

  const spinner = amount.locator('.fb-cell-editor__spinner');

  await expect(spinner).toBeVisible();
  await expect(spinner).toHaveCSS('width', '12px');
  release();
  await expect(spinner).toHaveCount(0, { timeout: 10_000 });
});

test('a cell save and the live update it causes refresh the list one after the other', async ({
  page,
}) => {
  const name = `Refresh ${stamp()}`;
  const refreshes: string[] = [];

  await create(page, 'deals', { name, amount: 10, stage: 'lead' });
  await openDeals(page, name);

  let release = () => undefined as void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });

  await page.route(
    (url) => url.pathname === '/collections/deals',
    async (route) => {
      if (route.request().headers().rsc === '1') {
        refreshes.push(route.request().url());
        await held;
      }

      await route.fallback();
    },
  );

  const amount = cell(page, name, 'amount');

  await amount.click();
  await expect(editor(amount).locator('input')).toBeFocused();

  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const source = new EventSource('/api/frogbot/changes?collections=deals');

        source.addEventListener('open', () => resolve());
        source.addEventListener('changes', () => Object.assign(window, { heardChange: true }));
      }),
  );

  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('11');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => 'heardChange' in window);
  await expect.poll(() => refreshes.length).toBe(1);

  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );

  expect(refreshes, 'the live update waits for the save’s own refresh').toHaveLength(1);

  release();
  await expect.poll(() => refreshes.length).toBe(2);
  await expect(editor(amount)).toHaveCount(0);
  await expect(amount).toContainText('$11.00');

  expect(
    await page.evaluate(() => 'heardChange' in window),
    'the list refreshes in place, with no full reload',
  ).toBe(true);
});

test('clicking elsewhere saves, and the open panel shows the new value', async ({ page }) => {
  await page.setViewportSize({ height: 900, width: 1680 });
  const name = `Panel ${stamp()}`;
  const deal = await create(page, 'deals', { name, amount: 100, stage: 'lead' });

  await openDeals(page, name);

  await page.locator('tbody tr', { hasText: name }).getByRole('link', { name }).click();
  await expect(page.locator('.fb-record-panel')).toBeVisible();

  const amount = cell(page, name, 'amount');

  await amount.click();
  await expect(page.locator('.fb-record-panel')).toBeVisible();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('321');
  await page.locator('.fb-record-panel').getByText('Amount', { exact: true }).click();

  await expect(editor(amount)).toHaveCount(0);
  await expect.poll(async () => (await stored(page, 'deals', deal.id)).amount).toBe(321);
  await expect(page.locator('.fb-record-panel input[name="amount"]')).toHaveValue('321');
});

test('a title link waits for the open cell to save, and stays when the save fails', async ({
  page,
}) => {
  await page.setViewportSize({ height: 900, width: 1680 });
  const name = `Leave ${stamp()}`;
  const deal = await create(page, 'deals', { name, amount: 100, stage: 'lead' });
  let refuse = true;

  await openDeals(page, name);

  await page.route(
    (url) => url.pathname === `/api/deals/${deal.id}`,
    (route) =>
      refuse && route.request().method() === 'PATCH'
        ? route.fulfill({
            contentType: 'application/json',
            json: {
              errors: [
                {
                  data: { errors: [{ message: 'Amount is too high.', path: 'amount' }] },
                  message: 'The following field is invalid: Amount',
                  name: 'ValidationError',
                },
              ],
            },
            status: 400,
          })
        : route.fallback(),
  );

  const amount = cell(page, name, 'amount');
  const link = page.locator('tbody tr', { hasText: name }).getByRole('link', { name });

  await amount.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('654');
  await link.click();

  await expect(page.locator('.fb-cell-popover[role="alert"]')).toHaveText('Amount is too high.');
  await expect(editor(amount).locator('input')).toHaveValue('654');
  await expect(page).not.toHaveURL(/[?&]record=/);
  await expect(page.locator('.fb-record-panel')).toHaveCount(0);
  await page.screenshot({ path: path.join(shots, 'cell-edit-leave-refused.png') });

  refuse = false;
  await link.click();

  await expect(page).toHaveURL(new RegExp(`[?&]record=${deal.id}`));
  await expect(page.locator('.fb-record-panel input[name="amount"]')).toHaveValue('654');
  expect((await stored(page, 'deals', deal.id)).amount).toBe(654);
  await page.screenshot({ path: path.join(shots, 'cell-edit-leave-saved.png') });
});

test('select-all pressed while the editor loads selects the old value', async ({ page }) => {
  const name = `SelectAll ${stamp()}`;
  const deal = await create(page, 'deals', { name, amount: 100, stage: 'lead' });

  let release = () => undefined as void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });

  await openDeals(page, name);

  await page.route(`**/api/deals/${deal.id}?*`, async (route) => {
    if (route.request().method() === 'GET') await held;
    await route.fallback();
  });

  const amount = cell(page, name, 'amount');

  await amount.click();
  await page.keyboard.press('ControlOrMeta+a');
  release();
  await expect(editor(amount).locator('input')).toBeFocused();
  await page.keyboard.type('321');
  await page.keyboard.press('Enter');

  await expect.poll(async () => (await stored(page, 'deals', deal.id)).amount).toBe(321);
});

test('selection, the title link and plain cells never start an edit on click', async ({ page }) => {
  const name = `Plain ${stamp()}`;

  await create(page, 'tasks', { title: name, status: 'todo' });
  await openTasks(page, name);

  const row = page.locator('tbody tr', { hasText: name });

  await row.locator('td.cell-_select input[type="checkbox"]').check();
  await expect(page.locator('.fb-cell-editor')).toHaveCount(0);
  await expect(row.locator('td.cell-title')).toHaveAttribute('data-cell-edit-click', 'false');
  await expect(row.locator('td.cell-deal')).not.toHaveAttribute('data-cell-edit');
  await expect(row.locator('td.cell-status')).toHaveAttribute('data-cell-edit', 'status');

  await row.locator('td.cell-deal').click();
  await expect(page.locator('.fb-record-panel')).toBeVisible();
  await expect(page.locator('.fb-cell-editor')).toHaveCount(0);
});

test('a checkbox cell shows a checkbox, and one click saves it in place', async ({ page }) => {
  const name = `Check ${stamp()}`;
  const task = await create(page, 'tasks', { title: name, completed: false });
  const sent = patches(page);

  await openTasks(page, name);

  const completed = cell(page, name, 'completed');
  const box = completed.getByRole('checkbox', { name: 'Completed' });

  await expect(box).not.toBeChecked();
  await expect(box).toBeEnabled();
  await expect(completed.locator('code')).toHaveCount(0);
  await expect(completed).not.toHaveAttribute('data-cell-edit');

  await box.click();
  await expect(box).toBeChecked();
  await expect(editor(completed)).toHaveCount(0);
  await expect.poll(async () => (await stored(page, 'tasks', task.id)).completed).toBe(true);
  expect(sent).toHaveLength(1);

  await page.reload();
  await expect(box).toBeChecked();

  await box.focus();
  await page.keyboard.press('Space');
  await expect(box).not.toBeChecked();
  await expect.poll(async () => (await stored(page, 'tasks', task.id)).completed).toBe(false);
});

test('a failed checkbox save shows the error and puts the box back', async ({ page }) => {
  const name = `Check fail ${stamp()}`;

  await create(page, 'tasks', { title: name, completed: false });
  await openTasks(page, name);

  await page.route('**/api/tasks/*', (route) =>
    route.request().method() === 'PATCH'
      ? route.fulfill({
          body: JSON.stringify({
            errors: [
              {
                data: { errors: [{ message: 'Tasks are frozen', path: 'completed' }] },
                message: 'The following field is invalid: completed',
                name: 'ValidationError',
              },
            ],
          }),
          contentType: 'application/json',
          status: 400,
        })
      : route.fallback(),
  );

  const box = cell(page, name, 'completed').getByRole('checkbox', { name: 'Completed' });

  await box.click();
  await expect(page.getByText('Tasks are frozen')).toBeVisible();
  await expect(box).not.toBeChecked();
});

test('a checkbox column the view does not edit shows a read-only checkbox', async ({ page }) => {
  const title = `All day ${stamp()}`;

  await create(page, 'activities', {
    allDay: true,
    end: '2026-03-02T10:00:00.000Z',
    start: '2026-03-02T09:00:00.000Z',
    title,
  });

  await prepareView(page);

  await page.goto(
    `/collections/activities?search=${encodeURIComponent(title)}&columns=${encodeURIComponent(JSON.stringify(['title', 'allDay']))}`,
  );

  const box = cell(page, title, 'allDay').getByRole('checkbox');

  await expect(box).toBeChecked();
  await expect(box).toBeDisabled();
  await expect(cell(page, title, 'allDay').locator('code')).toHaveCount(0);
});

async function pickPriority(page: Page, target: Locator, label: string) {
  await target.click();
  await menu(page).getByRole('option', { name: label }).click();
  await expect(editor(target)).toHaveCount(0);
}

test('a cell edit on the record open in the panel with unsaved edits asks first', async ({
  page,
}) => {
  await page.setViewportSize({ height: 900, width: 1680 });
  const title = `PanelGuard ${stamp()}`;
  const task = await create(page, 'tasks', { title, priority: 'low', notes: 'old' });

  await openTasks(page, title);
  await page.locator('tbody tr', { hasText: title }).getByRole('link', { name: title }).click();

  const panel = page.locator('.fb-record-panel');
  const notes = panel.locator('textarea[name="notes"], #field-notes').first();
  const modal = page.locator('#fb-record-panel-leave');
  const priority = cell(page, title, 'priority');

  await notes.fill('new notes');
  await priority.click();
  await expect(modal).toBeVisible();
  await modal.getByRole('button', { name: 'Stay on this page' }).click();
  await expect(editor(priority)).toHaveCount(0);
  await expect(notes).toHaveValue('new notes');

  await priority.click();
  await modal.getByRole('button', { name: 'Leave anyway' }).click();
  await menu(page).getByRole('option', { name: 'High' }).click();

  await expect.poll(async () => (await stored(page, 'tasks', task.id)).priority).toBe('high');
  await expect(notes).toHaveValue('old');
  await expect(panel).toContainText('High');
  await expect(page.locator('#document-stale-data')).toHaveCount(0);

  await notes.fill('newer notes');
  await panel.locator('.fb-record-panel-header__save').click();
  await expect.poll(async () => (await stored(page, 'tasks', task.id)).notes).toBe('newer notes');
  expect((await stored(page, 'tasks', task.id)).priority).toBe('high');
});

test('saving a cell keeps the row selected', async ({ page }) => {
  const title = `Select ${stamp()}`;
  const task = await create(page, 'tasks', { title, priority: 'low' });

  await openTasks(page, title);

  const select = page
    .locator('tbody tr', { hasText: title })
    .locator('td.cell-_select input[type="checkbox"]');

  await select.check();
  await pickPriority(page, cell(page, title, 'priority'), 'High');
  await expect.poll(async () => (await stored(page, 'tasks', task.id)).priority).toBe('high');
  await expect(cell(page, title, 'priority')).toContainText('High');
  await expect(select).toBeChecked();
});

async function shootEditing(page: Page, target: Locator, file: string, open?: Locator) {
  await target.scrollIntoViewIfNeeded();
  await target.click();
  await expect((open ?? editor(target)).locator('input').first()).toBeFocused();
  await page.screenshot({ animations: 'disabled', path: path.join(shots, file) });
}

test('shoots the deals list editing a money and a select cell', async ({ page }) => {
  test.setTimeout(90_000);

  await prepareView(page);
  await phoneTable(page, 'deals');

  for (const colorScheme of themes) {
    await setAdminTheme(page, colorScheme);
    await page.emulateMedia({ colorScheme });

    for (const viewport of viewports) {
      const suffix = `${colorScheme}-${viewport.width}.png`;

      await page.setViewportSize(viewport);
      await page.goto('/collections/deals');

      const row = page
        .locator('tbody tr')
        .filter({ has: page.locator('td.cell-amount') })
        .first();

      const amount = row.locator('td.cell-amount');
      const stage = row.locator('td.cell-stage');

      await shootEditing(page, amount, `deals-cell-edit-amount-${suffix}`);
      await page.keyboard.press('Escape');
      await expect(editor(amount)).toHaveCount(0);

      await shootEditing(page, stage, `deals-cell-edit-stage-${suffix}`, menu(page));
      await page.keyboard.press('Escape');
      await expect(editor(stage)).toHaveCount(0);
    }
  }
});

test('a cell edit offers Undo, which puts the old value back', async ({ page }) => {
  const name = `Undo ${stamp()}`;
  const deal = await create(page, 'deals', { name, amount: 1000, stage: 'lead' });

  await openDeals(page, name);

  const stage = cell(page, name, 'stage');
  await stage.click();

  await expect(menu(page).getByRole('option', { name: 'Lead' })).toHaveAttribute(
    'aria-selected',
    'true',
  );

  await page.keyboard.type('Won');
  await expect(menu(page).getByRole('option')).toHaveText(['Won']);
  await page.keyboard.press('Enter');
  await expect(stage).toBeFocused();

  const toast = page.locator('.payload-toast-item.fb-undo-toast', {
    hasText: 'Stage changed to Won',
  });

  await toast.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(async () => (await stored(page, 'deals', deal.id)).stage).toBe('lead');
  await expect(stage).toContainText('Lead');
  await expect(toast).toHaveCount(0);
});

test('the title opens the record, its pencil renames, and Space opens the panel', async ({
  page,
}) => {
  const name = `Title ${stamp()}`;
  const task = await create(page, 'tasks', { title: name });

  await openTasks(page, name);

  const title = cell(page, name, 'title');
  const link = title.getByRole('link', { name });

  await expect(link).toHaveAttribute('href', new RegExp(`/collections/tasks/${task.id}$`));
  await link.click();
  await expect(page).toHaveURL(new RegExp(`[?&]record=${task.id}`));
  await expect(page.locator('.fb-record-panel')).toBeVisible();
  await expect(editor(title)).toHaveCount(0);
  await openTasks(page, name);

  await title.hover();
  await page.getByRole('button', { name: 'Rename' }).click();
  await expect(editor(title).locator('input')).toBeFocused();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type(`${name} renamed`);
  await page.keyboard.press('Enter');

  await expect
    .poll(async () => (await stored(page, 'tasks', task.id)).title)
    .toBe(`${name} renamed`);

  const renamed = cell(page, `${name} renamed`, 'title');

  await expect(renamed).toBeFocused();
  await page.keyboard.press('F2');
  await expect(editor(renamed).locator('input')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(editor(renamed)).toHaveCount(0);

  await page.keyboard.press(' ');
  await expect(page).toHaveURL(new RegExp(`[?&]record=${task.id}`));
  await expect(page.locator('.fb-record-panel')).toBeVisible();
});

test('the Rename pencil takes the background of its row', async ({ page }) => {
  const name = `Blend ${stamp()}`;
  const tasks = [];

  for (const n of [1, 2, 3]) tasks.push(await create(page, 'tasks', { title: `${name} ${n}` }));

  await prepareView(page);
  await page.goto(`/collections/tasks?search=${encodeURIComponent(name)}&record=${tasks[1].id}`);
  await expect(page.locator('.fb-record-panel')).toBeVisible();

  const paint = (target: Locator) =>
    target.evaluate((node) => {
      const style = getComputedStyle(node);

      return `${style.backgroundColor} ${style.backgroundImage}`;
    });

  const blends = async (title: Locator) => {
    await title.hover();

    const pencil = title.locator('.fb-cell-pencil');

    await expect(pencil).toBeVisible();
    expect(await paint(pencil)).toBe(await paint(title));
  };

  await cell(page, `${name} 3`, '_select').locator('input').check();

  await blends(cell(page, `${name} 1`, 'title'));
  await blends(cell(page, `${name} 2`, 'title'));
  await blends(cell(page, `${name} 3`, 'title'));
});

test('the Rename pencil shows only on the hovered row, with a tooltip', async ({ page }) => {
  const name = `Pencil ${stamp()}`;

  for (const n of [1, 2, 3]) await create(page, 'tasks', { title: `${name} ${n}` });

  await prepareView(page);
  await page.goto(`/collections/tasks?search=${encodeURIComponent(name)}`);

  const pencil = (n: number) => cell(page, `${name} ${n}`, 'title').locator('.fb-cell-pencil');

  await cell(page, `${name} 1`, '_select').locator('input').click();
  await page.keyboard.down('Shift');
  await cell(page, `${name} 3`, '_select').locator('input').click();
  await page.keyboard.up('Shift');

  await cell(page, `${name} 2`, 'title').hover();
  await expect(pencil(2)).toBeVisible();
  await expect(pencil(3)).toBeHidden();
  await expect(pencil(1)).toBeHidden();

  await pencil(2).hover();
  await expect(page.getByRole('tooltip', { name: 'Rename' })).toBeVisible();
});

test('a select cell menu stays inside the viewport and typing filters it', async ({ page }) => {
  const name = `Menu ${stamp()}`;

  await create(page, 'tasks', { title: name, priority: 'low' });
  await phoneTable(page, 'tasks');
  await page.setViewportSize({ width: 390, height: 844 });
  await openTasks(page, name);

  const priority = cell(page, name, 'priority');

  await priority.scrollIntoViewIfNeeded();
  await priority.click();
  await expect(menu(page).getByRole('option')).toHaveText(['Low', 'Medium', 'High', 'No value']);

  const box = await menu(page).boundingBox();

  expect(box).not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.y).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(390);
  expect(box!.y + box!.height).toBeLessThanOrEqual(844);

  await page.keyboard.type('hi');
  await expect(menu(page).getByRole('option')).toHaveText(['High']);
  await page.keyboard.press('Escape');
  await expect(editor(priority)).toHaveCount(0);

  await priority.focus();
  await page.keyboard.type('me');
  await expect(menu(page).getByRole('option')).toHaveText(['Medium']);
  await page.keyboard.press('Enter');
  await expect(priority).toContainText('Medium');
});

test('a date cell menu hangs from its cell inside the viewport, above it in the bottom row', async ({
  page,
}) => {
  const name = `DateMenu ${stamp()}`;
  const deal = await create(page, 'deals', { name, amount: 1, stage: 'lead' });

  await page.setViewportSize({ width: 1600, height: 1000 });
  await prepareView(page);
  await page.goto('/collections/deals?groupBy=&limit=50');

  const rows = page.locator('.fb-list-grid tbody tr');
  const dateMenu = page.locator('.fb-date-menu');

  const open = async (row: Locator) => {
    const target = row.locator('td.cell-closeDate');

    await target.scrollIntoViewIfNeeded();
    await target.click();
    await expect(dateMenu).toBeVisible();

    const boxes = { cell: (await target.boundingBox())!, menu: (await dateMenu.boundingBox())! };

    expect(boxes.menu.x).toBeGreaterThanOrEqual(0);
    expect(boxes.menu.y).toBeGreaterThanOrEqual(0);
    expect(boxes.menu.x + boxes.menu.width).toBeLessThanOrEqual(1600);
    expect(boxes.menu.y + boxes.menu.height).toBeLessThanOrEqual(1000);
    expect(Math.abs(boxes.menu.x - boxes.cell.x)).toBeLessThanOrEqual(2);
    await page.keyboard.press('Escape');
    await expect(dateMenu).toHaveCount(0);

    return boxes;
  };

  const top = await open(rows.first());

  expect(top.menu.y).toBeGreaterThanOrEqual(top.cell.y + top.cell.height);

  const bottom = await open(rows.last());

  expect(bottom.menu.y + bottom.menu.height).toBeLessThanOrEqual(bottom.cell.y);

  await openDeals(page, name);

  const closeDate = cell(page, name, 'closeDate');

  await closeDate.click();
  await dateMenu.getByRole('button', { name: 'Tomorrow' }).click();
  await expect(dateMenu).toHaveCount(0);
  await expect(closeDate).toBeFocused();
  await expect
    .poll(async () => String((await stored(page, 'deals', deal.id)).closeDate))
    .toBe('2026-06-16T12:00:00.000Z');
});

test('Cmd or Ctrl and a click on a title opens the record page', async ({ page }) => {
  const name = `CmdClick ${stamp()}`;
  const task = await create(page, 'tasks', { title: name });

  await openTasks(page, name);

  const popup = page.context().waitForEvent('page');

  await cell(page, name, 'title')
    .getByRole('link', { name })
    .click({ modifiers: ['ControlOrMeta'] });

  const opened = await popup;

  await expect(opened).toHaveURL(new RegExp(`/collections/tasks/${task.id}$`));
  await expect(page.locator('.fb-record-panel')).toHaveCount(0);
  await opened.close();
});
