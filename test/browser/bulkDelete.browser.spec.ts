import { expect, type Locator, type Page, test } from '@playwright/test';

import { tasksSlug } from './fixtures/header-slots/shared';

test.use({ viewport: { width: 1600, height: 1000 } });

const titles = ['Bulk one', 'Bulk two', 'Bulk three'];

async function createTask(page: Page, title: string): Promise<number> {
  const response = await page.request.post(`/api/${tasksSlug}`, { data: { title } });

  expect(response.ok(), await response.text()).toBe(true);

  return (await response.json()).doc.id as number;
}

async function storedTasks(page: Page): Promise<{ deletedAt?: null | string; title: string }[]> {
  const response = await page.request.get(`/api/${tasksSlug}?limit=0&trash=true&depth=0`);

  expect(response.ok()).toBe(true);

  return (await response.json()).docs;
}

function row(page: Page, title: string): Locator {
  return page.locator('tr', { has: page.locator('td', { hasText: new RegExp(`^${title}$`) }) });
}

async function selectTwo(page: Page): Promise<void> {
  await expect(row(page, titles[0])).toBeVisible();
  await row(page, titles[0]).getByRole('checkbox').check();
  await row(page, titles[1]).getByRole('checkbox').check();
}

async function openDelete(page: Page): Promise<Locator> {
  await page
    .locator('.fb-list-selection')
    .getByRole('button', { name: 'Delete', exact: true })
    .click();

  const dialog = page.getByRole('dialog');

  await expect(dialog).toBeVisible();

  return dialog;
}

const permanent = (dialog: Locator) =>
  dialog.getByRole('checkbox', { name: 'Skip trash and delete permanently' });

test.beforeEach(async ({ page }) => {
  await page.request.delete(`/api/${tasksSlug}?where[id][exists]=true&trash=true`);

  for (const title of titles) await createTask(page, title);
});

test.afterEach(async ({ page }) => {
  await page.request.patch(`/api/${tasksSlug}?where[title][like]=Undeletable&trash=true`, {
    data: { title: 'Deletable now' },
  });

  await page.request.delete(`/api/${tasksSlug}?where[id][exists]=true&trash=true`);
});

test('the dialog names the operation, and Cancel forgets the permanent choice', async ({
  page,
}) => {
  await page.goto(`/collections/${tasksSlug}`);
  await selectTwo(page);

  let dialog = await openDelete(page);

  await expect(dialog).toContainText('You are about to move 2 Tasks to the trash');
  await expect(dialog.getByRole('button', { name: 'Move to trash' })).toBeVisible();
  await expect(permanent(dialog)).not.toBeChecked();

  await permanent(dialog).check();

  await expect(dialog).toContainText('You are about to permanently delete 2 Tasks');
  await expect(dialog).not.toContainText('to the trash');
  await expect(dialog.getByRole('button', { name: 'Delete permanently' })).toBeVisible();

  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();

  dialog = await openDelete(page);

  await expect(permanent(dialog)).not.toBeChecked();
  await expect(dialog).toContainText('You are about to move 2 Tasks to the trash');

  const trashed = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === `/api/${tasksSlug}` &&
      ['DELETE', 'PATCH'].includes(response.request().method()),
  );

  await dialog.getByRole('button', { name: 'Move to trash' }).click();

  expect((await trashed).request().method()).toBe('PATCH');
  await expect(row(page, titles[0])).toHaveCount(0);

  const stored = await storedTasks(page);

  expect(stored).toHaveLength(3);
  expect(stored.filter((task) => task.deletedAt).map((task) => task.title)).toEqual(
    expect.arrayContaining([titles[0], titles[1]]),
  );
  expect(stored.find((task) => task.title === titles[2])?.deletedAt ?? null).toBeNull();
});

test('a permanent delete says so and removes only the selection', async ({ page }) => {
  await page.goto(`/collections/${tasksSlug}`);
  await selectTwo(page);

  const dialog = await openDelete(page);

  await permanent(dialog).check();
  await dialog.getByRole('button', { name: 'Delete permanently' }).click();
  await expect(row(page, titles[0])).toHaveCount(0);

  expect((await storedTasks(page)).map((task) => task.title)).toEqual([titles[2]]);
});

test('the trash view deletes permanently and says so', async ({ page }) => {
  await page.goto(`/collections/${tasksSlug}`);
  await selectTwo(page);
  await (await openDelete(page)).getByRole('button', { name: 'Move to trash' }).click();
  await expect(row(page, titles[0])).toHaveCount(0);

  await page.goto(`/collections/${tasksSlug}/trash`);
  await selectTwo(page);

  const dialog = await openDelete(page);

  await expect(dialog).toContainText('You are about to permanently delete 2 Tasks');
  await expect(permanent(dialog)).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Delete permanently' }).click();
  await expect(row(page, titles[0])).toHaveCount(0);

  expect((await storedTasks(page)).map((task) => task.title)).toEqual([titles[2]]);
});

const partialFailures = [
  { mode: 'trash', button: 'Move to trash', skipTrash: false, reason: 'trash' },
  { mode: 'permanent', button: 'Delete permanently', skipTrash: true, reason: 'delete' },
];

for (const { button, mode, reason, skipTrash } of partialFailures) {
  test(`a ${mode} delete that fails for some records names them`, async ({ page }) => {
    await createTask(page, 'Undeletable one');

    await page.goto(`/collections/${tasksSlug}`);
    await expect(row(page, 'Undeletable one')).toBeVisible();
    await page.locator('thead input[type="checkbox"]').first().check();

    const dialog = await openDelete(page);

    await permanent(dialog).setChecked(skipTrash);

    const response = page.waitForResponse(
      (candidate) =>
        new URL(candidate.url()).pathname === `/api/${tasksSlug}` &&
        ['DELETE', 'PATCH'].includes(candidate.request().method()),
    );

    await dialog.getByRole('button', { name: button }).click();

    const body = await (await response).json();

    expect(body.docs).toHaveLength(3);
    expect(body.errors).toHaveLength(1);
    await expect(page.getByText(body.message)).toBeVisible();
    await expect(page.getByText(`Fixture refuses to ${reason} Undeletable one`)).toBeVisible();
    await expect(page.getByText('An unknown error has occurred')).toHaveCount(0);
  });
}
