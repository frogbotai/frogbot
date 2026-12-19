import { type APIRequestContext, type Browser, expect, type Page, test } from '@playwright/test';

import { signedOut } from './__helpers/signIn';
import { projectsSlug, settingsSlug, tasksSlug, tenantsSlug } from './fixtures/multi-tenant/shared';

test.use({ viewport: { width: 1440, height: 900 } });
test.setTimeout(120_000);

const tenants = { acme: 'Acme Clinic', northwind: 'Northwind Dental' } as const;

const projects = {
  [tenants.acme]: ['Acme intake', 'Acme billing'],
  [tenants.northwind]: ['Northwind recall', 'Northwind hygiene', 'Northwind website'],
};

const limitedUser = { email: 'acme-staff@example.com', password: 'acme-staff-password' };

const picker = (page: Page) => page.locator('.fb-app-sidebar .tenant-selector');

async function findOne(request: APIRequestContext, slug: string, where: Record<string, string>) {
  const params = Object.fromEntries(
    Object.entries(where).map(([field, value]) => [`where[${field}][equals]`, value]),
  );

  const found = await request.get(`/api/${slug}`, { params: { ...params, depth: '0' } });

  expect(found.ok(), await found.text()).toBe(true);

  return (await found.json()).docs[0] as { id: number } | undefined;
}

async function ensure(request: APIRequestContext, slug: string, data: Record<string, unknown>) {
  const key = 'name' in data ? 'name' : 'title' in data ? 'title' : 'email';
  const existing = await findOne(request, slug, { [key]: String(data[key]) });

  if (existing) return existing.id;

  const created = await request.post(`/api/${slug}`, { data });

  expect(created.ok(), await created.text()).toBe(true);

  return (await created.json()).doc.id as number;
}

async function seed(page: Page) {
  const ids: Record<string, number> = {};

  for (const name of Object.values(tenants)) {
    ids[name] = await ensure(page.request, tenantsSlug, { name });
  }

  for (const [tenant, titles] of Object.entries(projects)) {
    for (const title of titles) {
      ids[title] = await ensure(page.request, projectsSlug, { tenant: ids[tenant], title });
    }
  }

  await ensure(page.request, 'users', {
    ...limitedUser,
    tenants: [{ tenant: ids[tenants.acme] }],
  });

  return ids;
}

async function pickTenant(page: Page, name: string) {
  await picker(page).locator('.rs__control').click();
  await page.locator('.rs__option', { hasText: name }).click();
  await expect(picker(page).locator('.rs__single-value')).toHaveText(name);
}

async function expectList(page: Page, shown: string[], hidden: string[]) {
  for (const title of shown) await expect(page.getByText(title, { exact: true })).toBeVisible();

  for (const title of hidden) await expect(page.getByText(title, { exact: true })).toHaveCount(0);
}

async function signInAs(
  browser: Browser,
  baseURL: string | undefined,
  email: string,
  password: string,
) {
  const context = await browser.newContext({ baseURL, storageState: signedOut });
  const page = await context.newPage();
  const login = await page.request.post('/api/users/login', { data: { email, password } });

  expect(login.ok(), await login.text()).toBe(true);

  return page;
}

test('the tenant picker sits under the logo, on its left edge, and scopes lists and new records', async ({
  page,
}) => {
  const ids = await seed(page);

  await page.goto(`/collections/${projectsSlug}`);

  const slot = page.locator('.fb-app-sidebar__slot--before-nav');

  await expect(slot.locator('.tenant-selector')).toBeVisible();

  const look = await page.locator('.fb-app-sidebar').evaluate((sidebar) => {
    const left = (selector: string) => {
      const element = sidebar.querySelector(selector);

      if (!element) return NaN;

      const range = document.createRange();

      range.selectNodeContents(element);

      return Math.round(
        (element.matches('.field-label') ? range : element).getBoundingClientRect().left,
      );
    };

    return {
      border: getComputedStyle(sidebar.querySelector('.tenant-selector')!).borderBottomWidth,
      box: left('.tenant-selector .rs__control'),
      label: left('.tenant-selector .field-label'),
      logo: left('.fb-app-sidebar__logo'),
      nav: left('.fb-app-sidebar__nav'),
    };
  });

  expect(look.border).toBe('0px');
  await expect(picker(page).locator('.field-label')).toHaveText('Brand');
  expect({ box: look.box, label: look.label, logo: look.logo }).toEqual({
    box: look.nav,
    label: look.nav,
    logo: look.nav,
  });
  await expect(picker(page).getByLabel('Brand')).toBeAttached();

  const order = await page.locator('.fb-app-sidebar').evaluate((sidebar) => {
    const top = (selector: string) =>
      sidebar.querySelector(selector)?.getBoundingClientRect().top ?? NaN;

    return {
      header: sidebar.querySelector('.fb-app-sidebar__header')?.getBoundingClientRect().bottom,
      nav: top('.fb-app-sidebar__nav'),
      picker: top('.tenant-selector'),
    };
  });

  expect(order.picker).toBeGreaterThanOrEqual(order.header ?? NaN);
  expect(order.picker).toBeLessThan(order.nav);

  await picker(page).locator('.rs__control').click();
  await expect(page.locator('.rs__option')).toHaveText([tenants.acme, tenants.northwind]);

  const edges = await page.evaluate(() => {
    const edge = (selector: string) => {
      const rect = document.querySelector(selector)?.getBoundingClientRect();

      return rect && { left: Math.round(rect.left), width: Math.round(rect.width) };
    };

    return { box: edge('.fb-app-sidebar .tenant-selector .rs__control'), menu: edge('.rs__menu') };
  });

  expect(edges.box?.left).toBeLessThan(16);
  expect(edges.menu).toEqual(edges.box);
  await page.keyboard.press('Escape');

  await expectList(page, [...projects[tenants.acme], ...projects[tenants.northwind]], []);

  await pickTenant(page, tenants.northwind);
  await expectList(page, projects[tenants.northwind], projects[tenants.acme]);

  const title = `Northwind launch ${Date.now()}`;

  await page.goto(`/collections/${projectsSlug}/create`);
  await expect(picker(page).locator('.rs__single-value')).toHaveText(tenants.northwind);
  await page.locator('#field-title').fill(title);
  await page.keyboard.press('ControlOrMeta+s');

  await expect
    .poll(async () => {
      const response = await page.request.get(`/api/${projectsSlug}`, {
        params: { depth: '0', 'where[title][equals]': title },
      });

      return (await response.json()).docs[0]?.tenant;
    })
    .toBe(ids[tenants.northwind]);
});

test('the picked tenant stays across pages and reloads', async ({ page }) => {
  const ids = await seed(page);

  await page.goto(`/collections/${projectsSlug}`);
  await pickTenant(page, tenants.acme);

  const cookie = (await page.context().cookies()).find(({ name }) => name === 'payload-tenant');

  expect(cookie?.value).toBe(String(ids[tenants.acme]));

  await page.reload();
  await expect(picker(page).locator('.rs__single-value')).toHaveText(tenants.acme);
  await expectList(page, projects[tenants.acme], projects[tenants.northwind]);

  await page.goto(`/collections/${tasksSlug}`);
  await expect(picker(page).locator('.rs__single-value')).toHaveText(tenants.acme);
});

test('a record opens in its own tenant, and relationship options follow the picked tenant', async ({
  page,
}) => {
  const ids = await seed(page);

  await page.goto(`/collections/${projectsSlug}`);
  await pickTenant(page, tenants.northwind);

  await page.goto(`/collections/${projectsSlug}/${ids['Acme intake']}`);
  await expect(page.locator('#field-title')).toHaveValue('Acme intake');
  await expect(picker(page).locator('.rs__single-value')).toHaveText(tenants.acme);
  await expect(picker(page).locator('.rs__control')).toHaveClass(/rs__control--is-disabled/);

  await page.goto(`/collections/${projectsSlug}`);
  await pickTenant(page, tenants.northwind);
  await page.goto(`/collections/${tasksSlug}/create`);
  await page.locator('#field-project .rs__control').click();

  const options = page.locator('.rs__option');

  await expect(options.first()).toBeVisible();
  await expect(options.filter({ hasText: /^Acme/ })).toHaveCount(0);

  for (const title of projects[tenants.northwind]) {
    await expect(options.filter({ hasText: title })).toHaveCount(1);
  }
});

test("a user's tenants limit what they see; an all-tenants user sees every tenant", async ({
  browser,
  baseURL,
  page,
}) => {
  const ids = await seed(page);

  const all = await page.request.get(`/api/${projectsSlug}`, { params: { limit: '100' } });

  expect((await all.json()).totalDocs).toBeGreaterThanOrEqual(5);

  const staff = await signInAs(browser, baseURL, limitedUser.email, limitedUser.password);
  const own = await staff.request.get(`/api/${projectsSlug}`, { params: { limit: '100' } });
  const titles = ((await own.json()).docs as { title: string }[]).map(({ title }) => title);

  expect(titles.sort()).toEqual([...projects[tenants.acme]].sort());

  const other = await staff.request.get(`/api/${projectsSlug}/${ids['Northwind recall']}`);

  expect(other.ok()).toBe(false);

  await staff.goto(`/collections/${projectsSlug}`);
  await expectList(staff, projects[tenants.acme], projects[tenants.northwind]);
  await expect(picker(staff)).toHaveCount(0);

  await staff.context().close();
});

test('a global-style collection keeps one record per tenant', async ({ page }) => {
  await seed(page);

  const greetings = {
    [tenants.acme]: 'Hello from Acme',
    [tenants.northwind]: 'Hello from Northwind',
  };

  for (const tenant of [tenants.acme, tenants.northwind]) {
    await page.goto(`/collections/${projectsSlug}`);
    await pickTenant(page, tenant);
    await page.goto(`/collections/${settingsSlug}`);
    await expect(page).toHaveURL(new RegExp(`/collections/${settingsSlug}/(\\d+|create)`));
    await page.locator('#field-greeting').fill(greetings[tenant]);
    await page.keyboard.press('ControlOrMeta+s');
    await expect(page).toHaveURL(new RegExp(`/collections/${settingsSlug}/\\d+`));
  }

  await page.goto(`/collections/${projectsSlug}`);
  await pickTenant(page, tenants.acme);
  await page.goto(`/collections/${settingsSlug}`);
  await expect(page.locator('#field-greeting')).toHaveValue(greetings[tenants.acme]);

  const docs = await page.request.get(`/api/${settingsSlug}`, { params: { depth: '0' } });

  expect((await docs.json()).totalDocs).toBe(2);
});

test('the collapsed rail hides the picker and takes no space for it', async ({ page }) => {
  await seed(page);
  await page.goto(`/collections/${projectsSlug}`);
  await expect(picker(page)).toBeVisible();

  await page.getByRole('button', { name: 'Close sidebar' }).click();
  await expect(page.locator('.fb-app-sidebar--collapsed')).toBeVisible();
  await expect(picker(page)).toBeHidden();

  const rail = await page.locator('.fb-app-sidebar').evaluate((sidebar) => ({
    slot: sidebar.querySelector('.fb-app-sidebar__slot--before-nav')?.getBoundingClientRect(),
    width: sidebar.getBoundingClientRect().width,
  }));

  expect(rail.width).toBeLessThan(80);
  expect(rail.slot?.width ?? 0).toBeLessThanOrEqual(rail.width);
  expect(rail.slot?.height ?? 0).toBe(0);

  await page.getByRole('button', { name: 'Open sidebar' }).click();
  await expect(picker(page)).toBeVisible();
});
