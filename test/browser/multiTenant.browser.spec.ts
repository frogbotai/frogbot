import { expect, type Page, test } from '@playwright/test';

import { projectsSlug, tenantsSlug } from './fixtures/multi-tenant/shared';

test.use({ viewport: { width: 1440, height: 900 } });
test.setTimeout(120_000);

const tenants = { acme: 'Acme Clinic', northwind: 'Northwind Dental' } as const;

const projects = {
  [tenants.acme]: ['Acme intake', 'Acme billing'],
  [tenants.northwind]: ['Northwind recall', 'Northwind hygiene', 'Northwind website'],
};

const picker = (page: Page) => page.locator('.fb-app-sidebar .tenant-selector');

async function ensureTenant(page: Page, name: string): Promise<number> {
  const found = await page.request.get(`/api/${tenantsSlug}`, {
    params: { 'where[name][equals]': name },
  });

  expect(found.ok(), await found.text()).toBe(true);

  const [existing] = (await found.json()).docs as { id: number }[];

  if (existing) return existing.id;

  const created = await page.request.post(`/api/${tenantsSlug}`, { data: { name } });

  expect(created.ok(), await created.text()).toBe(true);

  return (await created.json()).doc.id;
}

async function seed(page: Page) {
  const ids: Record<string, number> = {};

  for (const name of Object.values(tenants)) ids[name] = await ensureTenant(page, name);

  for (const [tenant, titles] of Object.entries(projects)) {
    for (const title of titles) {
      const found = await page.request.get(`/api/${projectsSlug}`, {
        params: { 'where[title][equals]': title },
      });

      if ((await found.json()).totalDocs > 0) continue;

      const created = await page.request.post(`/api/${projectsSlug}`, {
        data: { tenant: ids[tenant], title },
      });

      expect(created.ok(), await created.text()).toBe(true);
    }
  }

  return ids;
}

async function pickTenant(page: Page, name: string) {
  await picker(page).locator('.rs__control').click();
  await page.locator('.rs__option', { hasText: name }).click();
  await expect(picker(page).locator('.rs__single-value')).toHaveText(name);
}

test('the tenant picker sits under the logo and scopes lists and new records', async ({ page }) => {
  const ids = await seed(page);

  await page.goto(`/collections/${projectsSlug}`);

  const slot = page.locator('.fb-app-sidebar__slot--before-nav');

  await expect(slot.locator('.tenant-selector')).toBeVisible();

  const look = await picker(page).evaluate((selector) => {
    const label = selector.querySelector('.field-label')?.getBoundingClientRect();

    return {
      border: getComputedStyle(selector).borderBottomWidth,
      label: label && Math.max(label.width, label.height),
    };
  });

  expect(look).toEqual({ border: '0px', label: 1 });
  await expect(picker(page).getByLabel('Filter by Tenant')).toBeAttached();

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

  for (const title of [...projects[tenants.acme], ...projects[tenants.northwind]]) {
    await expect(page.getByText(title, { exact: true })).toBeVisible();
  }

  await pickTenant(page, tenants.northwind);

  for (const title of projects[tenants.northwind]) {
    await expect(page.getByText(title, { exact: true })).toBeVisible();
  }

  for (const title of projects[tenants.acme]) {
    await expect(page.getByText(title, { exact: true })).toHaveCount(0);
  }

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
