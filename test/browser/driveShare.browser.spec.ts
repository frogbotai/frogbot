import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, type Page, test } from '@playwright/test';

import { type AdminTheme, setAdminTheme } from './__helpers/adminTheme';

const parentField = '_h_folders';

const shots = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  'test-results',
  'drive-share',
);

type Doc = { id: number | string };

async function created(response: Awaited<ReturnType<Page['request']['post']>>): Promise<Doc> {
  expect(response.ok(), await response.text()).toBe(true);

  return ((await response.json()) as { doc: Doc }).doc;
}

async function person(page: Page, name: string): Promise<Doc> {
  const email = `${name.toLowerCase()}.${Date.now()}@example.com`;

  return created(
    await page.request.post('/api/users', { data: { email, name, password: 'teammate-pass-1' } }),
  );
}

async function folder(page: Page, name: string, parent?: Doc['id']): Promise<Doc> {
  return created(
    await page.request.post('/api/folders', { data: { name, [parentField]: parent } }),
  );
}

async function file(page: Page, name: string, parent: Doc['id']): Promise<Doc> {
  return created(
    await page.request.post('/api/files', {
      multipart: {
        _payload: JSON.stringify({ [parentField]: parent }),
        file: { buffer: Buffer.from(`${name} notes`), mimeType: 'text/plain', name },
      },
    }),
  );
}

async function sharing(page: Page, slug: string, id: Doc['id']) {
  const response = await page.request.get(`/api/${slug}/${id}?depth=0`);

  expect(response.ok()).toBe(true);

  return (await response.json()) as {
    viewers?: Doc['id'][];
    editors?: Doc['id'][];
    everyone?: string | null;
  };
}

async function addPerson(
  page: Page,
  box: ReturnType<Page['getByRole']>,
  email: string,
  level: 'Viewer' | 'Editor',
) {
  await box.getByRole('combobox', { name: 'Access for the new person' }).click();
  await page.getByRole('option', { name: level, exact: true }).click();
  await box.getByLabel('Find a person by email').fill(email);
  await box.getByRole('list', { name: 'People' }).getByRole('button').first().click();
  await expect(box.getByLabel('Find a person by email')).toHaveValue('');
}

function watchErrors(page: Page) {
  const errors: string[] = [];

  page.on('pageerror', (error) => errors.push(`page: ${error.message}`));

  page.on('response', (response) => {
    if (response.status() >= 400 && new URL(response.url()).hostname === 'localhost') {
      errors.push(`response: ${response.status()} ${response.url()}`);
    }
  });

  return errors;
}

test('shares a file from its edit view, and saving the document keeps it', async ({ page }) => {
  test.setTimeout(90_000);

  const errors = watchErrors(page);
  const stamp = Date.now();
  const ada = await person(page, 'Ada');
  const ben = await person(page, 'Ben');
  const cleo = await person(page, 'Cleo');
  const team = await folder(page, `Team ${stamp}`);
  const doc = await file(page, `plan-${stamp}.txt`, team.id);

  await page.request.post('/api/drive/share', {
    data: {
      item: { kind: 'folder', id: team.id },
      viewers: [cleo.id],
      editors: [],
      everyone: null,
    },
  });

  await page.goto(`/collections/files/${doc.id}`);

  const box = page.getByRole('region', { name: 'Share' });

  await expect(box.getByRole('list', { name: 'Shared with' })).toContainText('You');
  await expect(box.getByRole('region', { name: `Inherited from Team ${stamp}` })).toContainText(
    'Cleo',
  );

  const adaEmail = (
    (await (await page.request.get(`/api/users/${ada.id}`)).json()) as { email: string }
  ).email;

  const benEmail = (
    (await (await page.request.get(`/api/users/${ben.id}`)).json()) as { email: string }
  ).email;

  await addPerson(page, box, adaEmail, 'Viewer');
  await expect(box.getByRole('combobox', { name: 'Access for Ada' })).toHaveText('Viewer');
  await addPerson(page, box, benEmail, 'Editor');
  await expect(box.getByRole('combobox', { name: 'Access for Ben' })).toHaveText('Editor');

  await box.getByRole('combobox', { name: 'General access' }).click();
  await page.getByRole('option', { name: 'Restricted' }).click();
  await expect(box.getByRole('combobox', { name: 'General access' })).toHaveText('Restricted');

  await expect
    .poll(() => sharing(page, 'files', doc.id))
    .toMatchObject({ viewers: [ada.id], editors: [ben.id], everyone: null });

  await expect(page.getByText('You', { exact: true })).toHaveCount(1);

  for (const raw of ['owner', 'viewers', 'editors', 'everyone']) {
    await expect(page.locator(`[name="${raw}"], #field-${raw}`)).toHaveCount(0);
  }

  await page.locator('input[name="name"]').fill(`Plan ${stamp}`);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Updated successfully').first()).toBeVisible();

  expect(await sharing(page, 'files', doc.id)).toMatchObject({
    viewers: [ada.id],
    editors: [ben.id],
    everyone: null,
  });

  await page.reload();
  await expect(box.getByRole('combobox', { name: 'Access for Ada' })).toHaveText('Viewer');
  await expect(box.getByRole('combobox', { name: 'Access for Ben' })).toHaveText('Editor');
  expect(errors).toEqual([]);
});

test('lets an Editor of a file in a folder they cannot edit share it from the box', async ({
  browser,
  page,
}) => {
  const stamp = Date.now();
  const eve = await person(page, 'Eve');
  const parent = await folder(page, `Parent ${stamp}`);
  const doc = await file(page, `eve-${stamp}.txt`, parent.id);

  await page.request.post('/api/drive/share', {
    data: { item: { kind: 'file', id: doc.id }, viewers: [], editors: [eve.id], everyone: null },
  });

  const email = (
    (await (await page.request.get(`/api/users/${eve.id}`)).json()) as { email: string }
  ).email;

  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const as = await context.newPage();

  expect(
    (
      await as.request.post('/api/users/login', { data: { email, password: 'teammate-pass-1' } })
    ).ok(),
  ).toBe(true);

  await as.goto(`/collections/files/${doc.id}`);

  const box = as.getByRole('region', { name: 'Share' });

  await box.getByRole('combobox', { name: 'General access' }).click();
  await as.getByRole('option', { name: 'Everyone signed in can view' }).click();

  await expect
    .poll(() => sharing(as, 'files', doc.id))
    .toMatchObject({ editors: [eve.id], everyone: 'view' });

  await context.close();
});

test('offers Owner as a list column, and not the Share box', async ({ page }) => {
  await page.goto('/collections/files');
  await page.getByRole('button', { name: 'Display' }).click();
  await expect(page.getByRole('menuitemcheckbox', { name: 'Owner' })).toBeVisible();
  await expect(page.getByRole('menuitemcheckbox', { name: 'Share' })).toHaveCount(0);
});

test('shows no Share box while a folder is being created', async ({ page }) => {
  await page.goto('/collections/folders/create');
  await expect(page.locator('input[name="name"]')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Share' })).toHaveCount(0);
});

const widths = [
  { name: '1280', viewport: { width: 1280, height: 900 } },
  { name: '375', viewport: { width: 375, height: 812 } },
];

const themes: AdminTheme[] = ['light', 'dark'];

test('shoots the Share box on file and folder edit pages', async ({ page }) => {
  test.setTimeout(120_000);

  const stamp = Date.now();
  const ada = await person(page, 'Ada');
  const ben = await person(page, 'Ben');
  const team = await folder(page, `Launch ${stamp}`);
  const inner = await folder(page, `Assets ${stamp}`, team.id);
  const doc = await file(page, `brief-${stamp}.txt`, inner.id);

  await page.request.post('/api/drive/share', {
    data: { item: { kind: 'folder', id: team.id }, viewers: [ben.id], editors: [], everyone: null },
  });

  await page.request.post('/api/drive/share', {
    data: {
      item: { kind: 'folder', id: inner.id },
      viewers: [],
      editors: [ada.id],
      everyone: 'view',
    },
  });

  await page.request.post('/api/drive/share', {
    data: {
      item: { kind: 'file', id: doc.id },
      viewers: [ben.id],
      editors: [ada.id],
      everyone: null,
    },
  });

  for (const theme of themes) {
    await setAdminTheme(page, theme);

    for (const { name, viewport } of widths) {
      await page.setViewportSize(viewport);

      for (const [kind, slug, id] of [
        ['file', 'files', doc.id],
        ['folder', 'folders', inner.id],
      ] as const) {
        await page.goto(`/collections/${slug}/${id}`);

        const box = page.getByRole('region', { name: 'Share' });

        await expect(box.getByRole('combobox', { name: 'General access' })).toBeVisible();
        await box.scrollIntoViewIfNeeded();
        await page.screenshot({ path: path.join(shots, `${kind}-${name}-${theme}.png`) });
      }
    }
  }
});
