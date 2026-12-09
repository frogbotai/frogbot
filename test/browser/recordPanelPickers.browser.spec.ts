import path from 'node:path';

import { expect, type Page, test } from '@playwright/test';

const shots = process.env.RECORD_PANEL_BODY_DIR;
const todos: number[] = [];
const contacts: number[] = [];

const panel = (page: Page) => page.locator('.fb-record-panel');
const title = (page: Page) => page.locator('.fb-record-panel__layer .fb-record-panel-title__input');
const picker = (page: Page) => page.locator('.fb-panel-date__picker');
const dateInput = (page: Page, name: string) => panel(page).locator(`#field-${name} input`).first();

async function create(page: Page, collection: 'contacts' | 'todos', data: Record<string, unknown>) {
  const response = await page.request.post(`/api/${collection}`, { data });
  expect(response.ok()).toBe(true);
  const { doc } = (await response.json()) as { doc: { id: number } };
  (collection === 'todos' ? todos : contacts).push(doc.id);

  return doc.id;
}

async function open(page: Page, collection: 'contacts' | 'todos', id: number, name: string) {
  await page.goto(`/collections/${collection}?record=${id}`);
  await expect(title(page)).toHaveValue(name);
}

async function shoot(page: Page, name: string) {
  if (!shots) return;
  await page.screenshot({ path: path.join(shots, `${name}.png`) });
}

const local = (year: number, month: number, day: number, hours = 12, minutes = 2) =>
  new Date(year, month - 1, day, hours, minutes).toISOString();

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
});

test.afterEach(async ({ page }) => {
  for (const id of todos.splice(0)) await page.request.delete(`/api/todos/${id}`);

  for (const id of contacts.splice(0)) await page.request.delete(`/api/contacts/${id}`);
});

test('a person row shows an avatar, offers Assign to me when empty, and has no + button', async ({
  page,
}) => {
  const { user } = (await (await page.request.get('/api/users/me')).json()) as {
    user: { email: string; id: number };
  };

  const id = await create(page, 'todos', { title: 'Person row' });
  await open(page, 'todos', id, 'Person row');

  const owner = panel(page).locator('#field-owner');
  await expect(owner.locator('.rs__placeholder')).toBeVisible();
  await expect(owner.locator('.relationship-add-new')).toHaveCount(0);
  await shoot(page, 'person-empty');

  await owner.getByRole('button', { name: 'Assign to me' }).click();
  await expect(owner.locator('.rs__single-value .fb-user-avatar')).toBeVisible();
  await expect(owner.locator('.rs__single-value')).toContainText(user.email);
  await expect(owner.getByRole('button', { name: 'Assign to me' })).toHaveCount(0);

  await owner.locator('.rs__control').click();
  await expect(owner.locator('#field-owner-input')).toBeFocused();
  const first = page.locator('.fb-panel-person__menu .rs__option').first();
  await expect(first).toContainText('(you)');
  await expect(first.locator('.fb-user-avatar')).toBeVisible();
  await expect(first.locator('.fb-panel-select__check')).toBeVisible();
  await shoot(page, 'person-picker');
  await page.keyboard.press('Escape');

  await panel(page)
    .locator('.fb-record-panel-header')
    .getByRole('button', { name: 'Save' })
    .click();

  await expect
    .poll(async () => {
      const doc = (await (await page.request.get(`/api/todos/${id}?depth=0`)).json()) as {
        owner?: number;
      };

      return doc.owner;
    })
    .toBe(user.id);
});

test('the date picker opens with quick picks and the time centered, and Tomorrow keeps the time', async ({
  page,
}) => {
  const id = await create(page, 'contacts', {
    closeBy: local(2027, 12, 7),
    followUp: local(2027, 12, 1),
    title: 'Quick picks',
  });

  await open(page, 'contacts', id, 'Quick picks');

  await dateInput(page, 'followUp').click();
  await expect(picker(page)).toBeVisible();
  await expect(picker(page).locator('.fb-panel-date__pick')).toHaveText([
    'Today',
    'Tomorrow',
    'Next week (Mon)',
    '+1 week',
    'Clear',
  ]);

  const list = picker(page).locator('.react-datepicker__time-list');
  const noon = picker(page).locator('.fb-panel-date__time--target');
  await expect(noon).toHaveText('12:00 PM');
  await expect
    .poll(async () => {
      const [listBox, noonBox] = [(await list.boundingBox())!, (await noon.boundingBox())!];

      return Math.abs(noonBox.y + noonBox.height / 2 - (listBox.y + listBox.height / 2));
    })
    .toBeLessThan(28);

  await shoot(page, 'date-picker');

  await picker(page).getByRole('button', { name: 'Tomorrow' }).click();
  await expect(picker(page)).toHaveCount(0);
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const day = tomorrow.toLocaleDateString('en-US', { day: 'numeric', month: 'short' });
  await expect(dateInput(page, 'followUp')).toHaveValue(new RegExp(`^${day}, 12:02 PM$`));
});

test('typed dates parse on Enter, and junk shakes and keeps the old value', async ({ page }) => {
  const id = await create(page, 'contacts', { followUp: local(2027, 12, 1), title: 'Typed dates' });
  await open(page, 'contacts', id, 'Typed dates');

  await dateInput(page, 'followUp').click();
  const typed = picker(page).locator('.fb-panel-date__typed');
  await typed.fill('junk');
  await typed.press('Enter');
  await expect(typed).toHaveClass(/fb-panel-date__typed--invalid/);
  await expect(dateInput(page, 'followUp')).toHaveValue('Dec 1, 2027, 12:02 PM');
  await expect(panel(page)).toBeVisible();

  await typed.fill('fri 3pm');
  await typed.press('Enter');
  await expect(picker(page)).toHaveCount(0);
  await expect(dateInput(page, 'followUp')).toHaveValue(/, 3:00 PM$/);
});

test('moving the start past the end keeps the duration, and an end before the start swaps them', async ({
  page,
}) => {
  const id = await create(page, 'contacts', {
    closeBy: local(2027, 12, 7),
    followUp: local(2027, 12, 1),
    title: 'Range pair',
  });

  await page.request.post('/api/payload-preferences/collection-contacts-panel-rows', {
    data: { value: { open: true } },
  });

  await open(page, 'contacts', id, 'Range pair');

  await dateInput(page, 'followUp').click();
  await picker(page).locator('.fb-panel-date__typed').fill('dec 10 2027');
  await picker(page).locator('.fb-panel-date__typed').press('Enter');
  await expect(dateInput(page, 'followUp')).toHaveValue('Dec 10, 2027, 12:02 PM');
  await expect(dateInput(page, 'closeBy')).toHaveValue('Dec 16, 2027, 12:02 PM');

  await dateInput(page, 'closeBy').click();
  await picker(page).locator('.fb-panel-date__typed').fill('dec 3 2027');
  await picker(page).locator('.fb-panel-date__typed').press('Enter');
  await expect(dateInput(page, 'followUp')).toHaveValue('Dec 3, 2027, 12:02 PM');
  await expect(dateInput(page, 'closeBy')).toHaveValue('Dec 10, 2027, 12:02 PM');
});

test('on a 390 px phone the date picker and the person picker fit the screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const id = await create(page, 'contacts', {
    followUp: local(2027, 12, 1),
    title: 'Phone pickers',
  });

  await open(page, 'contacts', id, 'Phone pickers');

  await dateInput(page, 'followUp').click();
  const box = (await picker(page).boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await shoot(page, 'date-picker-phone');
  await page.keyboard.press('Escape');

  await panel(page).locator('#field-owner .rs__control').click();
  const menu = (await page.locator('.fb-panel-person__menu').boundingBox())!;
  expect(menu.x + menu.width).toBeLessThanOrEqual(390);
});
