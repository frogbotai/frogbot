import { expect, type Locator, type Page, type Route, test } from '@playwright/test';

import { caretToEnd } from './__helpers/caret';
import { pressPayloadHotkey } from './__helpers/hotkey';
import { forgetViewSetup } from './__helpers/viewSetup';
import { prepareView } from './__helpers/viewShots';
import { la, timezoneId, todayDate } from './fixtures/crm/shared';

test.use({ timezoneId });

type Task = { id: number; title: string };

const prefix = 'Panel spec';
const filter = `where[title][like]=${encodeURIComponent(prefix)}`;
const board = `/collections/tasks/board?${filter}`;
const list = `/collections/tasks?${filter}`;
const created: number[] = [];
const createdDeals: number[] = [];
const createdContacts: number[] = [];
const createdUrls: string[] = [];

async function createTask(page: Page, title: string, data: Record<string, unknown> = {}) {
  const response = await page.request.post('/api/tasks', {
    data: { status: 'todo', title: `${prefix} ${title}`, ...data },
  });

  expect(response.ok()).toBe(true);
  const { doc } = (await response.json()) as { doc: Task };
  created.push(doc.id);

  return doc;
}

const panel = (page: Page) => page.locator('.fb-record-panel');
const panelTitle = (page: Page) =>
  page.locator('.fb-record-panel__layer .fb-record-panel-title__input');

const card = (page: Page, task: Task) => page.locator('.frog-board__card', { hasText: task.title });
const recordParam = (page: Page) => new URL(page.url()).searchParams.get('record');

async function openOnBoard(page: Page, task: Task) {
  await card(page, task).click();
  await expect(panelTitle(page)).toHaveValue(task.title);
}

test.beforeEach(async ({ page }) => {
  await prepareView(page);
  await page.setViewportSize({ width: 1680, height: 900 });
  await forgetViewSetup(page, 'tasks');
  await page.request.delete('/api/payload-preferences/collection-tasks-panel');
});

test.afterEach(async ({ page }) => {
  for (const id of created.splice(0)) await page.request.delete(`/api/tasks/${id}?trash=true`);

  for (const id of createdDeals.splice(0)) {
    await page.request.delete(`/api/deals/${id}?trash=true`);
  }

  for (const id of createdContacts.splice(0)) await page.request.delete(`/api/contacts/${id}`);

  for (const url of createdUrls.splice(0)) await page.request.delete(url);

  await page.request.delete('/api/payload-preferences/collection-tasks-panel');
});

test('opens a board card beside the view, switches records and closes', async ({ page }) => {
  const a = await createTask(page, 'switch A');
  const b = await createTask(page, 'switch B');
  await page.goto(board);

  await openOnBoard(page, a);
  expect(recordParam(page)).toBe(String(a.id));
  await expect(card(page, a)).toHaveClass(/fb-record--selected/);
  await expect(page.locator('main.collection-view')).toHaveClass(/collection-view--panel-open/);

  await openOnBoard(page, b);
  expect(recordParam(page)).toBe(String(b.id));
  await expect(card(page, b)).toHaveClass(/fb-record--selected/);
  await expect(card(page, a)).not.toHaveClass(/fb-record--selected/);
  await expect(panel(page)).toHaveCount(1);

  await page.locator('main.collection-view .list-header').click({ position: { x: 4, y: 4 } });
  await expect(panel(page)).toHaveCount(0);
  expect(recordParam(page)).toBeNull();

  await openOnBoard(page, a);
  await page.keyboard.press('Escape');
  await expect(panel(page)).toHaveCount(0);
  await expect.poll(() => recordParam(page)).toBeNull();
});

test('keeps the done check, drag handle and title on one line beside the open panel', async ({
  page,
}) => {
  const a = await createTask(page, 'one line A with a title long enough to need truncating');

  await page.setViewportSize({ height: 900, width: 1280 });
  await page.goto(list);
  await page.locator('tbody tr', { hasText: a.title }).getByRole('link').first().click();
  await expect(panelTitle(page)).toHaveValue(a.title);

  const row = page.locator('tbody tr', { hasText: a.title });
  const middle = async (part: Locator) => {
    const box = (await part.boundingBox())!;

    return box.y + box.height / 2;
  };

  const middles = [
    await middle(row.locator('.fb-done-check')),
    await middle(row.locator('td.cell-_dragHandle > *').first()),
    await middle(row.locator('td.cell-title').getByRole('link')),
  ];

  expect(Math.max(...middles) - Math.min(...middles)).toBeLessThan(4);
  expect((await row.boundingBox())!.height).toBeLessThan(56);
});

test('opens list rows and calendar events in the panel, and Cmd-click opens a tab', async ({
  page,
  context,
}) => {
  const a = await createTask(page, 'list A', { dueDate: la(0, 12) });
  const b = await createTask(page, 'list B', { dueDate: la(1, 12) });
  await page.goto(list);

  await page.locator('tbody tr', { hasText: a.title }).getByRole('link').first().click();
  await expect(panelTitle(page)).toHaveValue(a.title);
  expect(new URL(page.url()).pathname).toBe('/collections/tasks');
  expect(recordParam(page)).toBe(String(a.id));
  await expect(page.locator('tbody tr', { hasText: a.title })).toHaveAttribute('data-selected', '');

  await page.locator('tbody tr', { hasText: b.title }).locator('td').last().click();
  await expect(panelTitle(page)).toHaveValue(b.title);

  const tab = context.waitForEvent('page');

  await page
    .locator('tbody tr', { hasText: a.title })
    .getByRole('link')
    .first()
    .click({ modifiers: ['ControlOrMeta'] });

  const opened = await tab;
  await opened.waitForLoadState();
  expect(new URL(opened.url()).pathname).toBe(`/collections/tasks/${a.id}`);
  await opened.close();
  await expect(panelTitle(page)).toHaveValue(b.title);

  await page.goto(`/collections/tasks/calendar?date=${todayDate}&${filter}`);
  await page.locator('.frog-calendar__event', { hasText: a.title }).first().click();
  await expect(panelTitle(page)).toHaveValue(a.title);
  expect(recordParam(page)).toBe(String(a.id));
});

test('reopens from a pasted link and a reload, and Back skips the records', async ({ page }) => {
  const a = await createTask(page, 'link A');
  const b = await createTask(page, 'link B');

  await page.goto('/');
  await page.goto(`${board}&record=${a.id}`);
  await expect(panelTitle(page)).toHaveValue(a.title);

  await page.reload();
  await expect(panelTitle(page)).toHaveValue(a.title);

  await openOnBoard(page, b);
  await page.goBack();
  await expect(page).toHaveURL(/\/$/);
});

test('saves with Save and Cmd-S, and the card changes only when it saves', async ({ page }) => {
  const a = await createTask(page, 'save A');
  await page.goto(board);
  await openOnBoard(page, a);

  await panelTitle(page).fill(`${a.title} edited`);
  await expect(card(page, a)).toContainText(a.title);
  await expect(page.locator('.frog-board__card', { hasText: 'edited' })).toHaveCount(0);

  await page.locator('.fb-record-panel-header__save').click();
  await expect(page.locator('.frog-board__card', { hasText: `${a.title} edited` })).toHaveCount(1);

  await panelTitle(page).fill(`${a.title} again`);
  await pressPayloadHotkey(page, 's');
  await expect(page.locator('.frog-board__card', { hasText: `${a.title} again` })).toHaveCount(1);

  await page.reload();
  await expect(panelTitle(page)).toHaveValue(`${a.title} again`);
});

test('asks before switching away from unsaved edits', async ({ page }) => {
  const a = await createTask(page, 'guard A');
  const b = await createTask(page, 'guard B');
  await page.goto(board);
  await openOnBoard(page, a);

  await panelTitle(page).fill(`${a.title} unsaved`);
  await card(page, b).click();
  const modal = page.locator('#fb-record-panel-leave');
  await expect(modal).toBeVisible();
  await modal.getByRole('button', { name: 'Stay on this page' }).click();
  await expect(modal).toBeHidden();
  await expect(panelTitle(page)).toHaveValue(`${a.title} unsaved`);

  await page.keyboard.press('Escape');
  await expect(modal).toBeVisible();
  await modal.getByRole('button', { name: 'Leave anyway' }).click();
  await expect(panel(page)).toHaveCount(0);

  await openOnBoard(page, a);
  await panelTitle(page).fill(`${a.title} unsaved`);
  await card(page, b).click();
  await modal.getByRole('button', { name: 'Leave anyway' }).click();
  await expect(panelTitle(page)).toHaveValue(b.title);
  await panelTitle(page).fill(`${b.title} unsaved`);
  await panel(page).getByRole('button', { name: 'More options' }).click();
  await page.locator('#action-panel-duplicate').click();
  await expect(modal).toBeVisible();
  await modal.getByRole('button', { name: 'Stay on this page' }).click();
  await expect(modal).toBeHidden();
  await expect(panelTitle(page)).toHaveValue(`${b.title} unsaved`);
  expect(recordParam(page)).toBe(String(b.id));
});

test('j and k step through records in view order, guarded like Esc', async ({ page }) => {
  const a = await createTask(page, 'step A');
  const b = await createTask(page, 'step B');
  const c = await createTask(page, 'step C');
  await page.goto(`${list}&sort=title`);
  await page.locator('tbody tr', { hasText: a.title }).locator('td').last().click();
  await expect(panelTitle(page)).toHaveValue(a.title);
  const historyLength = await page.evaluate(() => history.length);

  await page.keyboard.press('k');
  await expect(panelTitle(page)).toHaveValue(a.title);
  await page.keyboard.press('j');
  await expect(panelTitle(page)).toHaveValue(b.title);
  await expect.poll(() => recordParam(page)).toBe(String(b.id));
  await page.keyboard.press('j');
  await expect(panelTitle(page)).toHaveValue(c.title);
  await page.keyboard.press('j');
  await expect(panelTitle(page)).toHaveValue(c.title);
  await page.keyboard.press('k');
  await expect(panelTitle(page)).toHaveValue(b.title);
  expect(await page.evaluate(() => history.length)).toBe(historyLength);

  await caretToEnd(panelTitle(page));
  await panelTitle(page).press('j');
  await expect(panelTitle(page)).toHaveValue(`${b.title}j`);
  expect(recordParam(page)).toBe(String(b.id));

  await panelTitle(page).blur();
  await page.keyboard.press('j');
  const modal = page.locator('#fb-record-panel-leave');
  await expect(modal).toBeVisible();
  await page.keyboard.press('k');
  await modal.getByRole('button', { name: 'Stay on this page' }).click();
  await expect(modal).toBeHidden();
  await expect(panelTitle(page)).toHaveValue(`${b.title}j`);

  await panelTitle(page).blur();
  await page.keyboard.press('k');
  await modal.getByRole('button', { name: 'Leave anyway' }).click();
  await expect(panelTitle(page)).toHaveValue(a.title);

  await panel(page).getByRole('button', { name: 'More options' }).click();
  await page.keyboard.press('j');
  await expect(panelTitle(page)).toHaveValue(a.title);
  await page.keyboard.press('Escape');

  await page.goto(board);
  const titles = await page.locator('.frog-board__card').allInnerTexts();
  const order = [a, b, c].sort(
    (x, y) =>
      titles.findIndex((text) => text.includes(x.title)) -
      titles.findIndex((text) => text.includes(y.title)),
  );

  await openOnBoard(page, order[0]);
  await page.keyboard.press('j');
  await expect(panelTitle(page)).toHaveValue(order[1].title);
});

test('lays out the title, the properties in order once, then the rest', async ({ page }) => {
  const a = await createTask(page, 'layout A');
  await page.goto(board);
  await openOnBoard(page, a);

  await expect(page.locator('.fb-record-panel-properties .field-label')).toHaveText([
    /Status/,
    /Priority/,
    /Due Date/,
    /Assignee/,
    /Deal/,
    /Contact/,
  ]);

  for (const label of ['Title', 'Status', 'Priority', 'Due Date', 'Assignee', 'Deal', 'Contact']) {
    await expect(
      panel(page).locator('.field-label', { hasText: new RegExp(`^${label}`) }),
    ).toHaveCount(label === 'Title' ? 0 : 1);
  }

  await expect(panel(page).locator('.field-label', { hasText: /^Notes/ })).toHaveCount(1);
});

test('empty person and relationship rows name what is missing', async ({ page }) => {
  const a = await createTask(page, 'empty A');
  await page.goto(board);
  await openOnBoard(page, a);

  const rowPlaceholder = (label: string) =>
    panel(page)
      .locator('.fb-record-panel-properties__row', {
        has: page.locator('.field-label', { hasText: new RegExp(`^${label}`) }),
      })
      .locator('.rs__placeholder');

  await expect(rowPlaceholder('Assignee')).toHaveText('No assignee');
  await expect(rowPlaceholder('Deal')).toHaveText('No deal');
  await expect(rowPlaceholder('Contact')).toHaveText('No contact');
});

test('wraps long values instead of cutting them off in a panel narrower than 420 px', async ({
  page,
}) => {
  const me = ((await (await page.request.get('/api/users/me')).json()) as { user: { id: number } })
    .user;

  const response = await page.request.post('/api/deals', {
    data: { name: `${prefix} Lumen Labs renewal for the whole team`, stage: 'lead' },
  });

  expect(response.ok()).toBe(true);
  const deal = ((await response.json()) as { doc: { id: number } }).doc;
  createdDeals.push(deal.id);
  const a = await createTask(page, 'narrow values', { assignee: me.id, deal: deal.id });

  await page.setViewportSize({ width: 1000, height: 900 });
  await page.goto(`${list}&record=${a.id}`);
  await expect(panelTitle(page)).toHaveValue(a.title);
  await expect(panel(page).locator('.fb-panel-person__name')).toBeVisible();
  await expect(panel(page).locator('.rs__single-value', { hasText: 'Lumen Labs' })).toBeVisible();
  expect((await panel(page).boundingBox())!.width).toBeLessThan(420);

  const clipped = () =>
    panel(page)
      .locator('.fb-record-panel__layer .fb-record-panel-properties__row *')
      .evaluateAll((elements) =>
        elements
          .filter(
            (element) =>
              element.children.length === 0 &&
              element.textContent?.trim() &&
              element.scrollWidth > element.clientWidth + 1 &&
              getComputedStyle(element).overflow !== 'visible',
          )
          .map((element) => element.textContent),
      );

  await expect.poll(clipped).toEqual([]);

  const open = panel(page).getByRole('button', { name: `Open ${prefix} Lumen Labs` });
  await expect(open).toHaveClass(/fb-panel-open/);

  const fits = () =>
    open.evaluate((button) => {
      const row = button.closest('.fb-record-panel-properties__row')!.getBoundingClientRect();
      const value = button.closest('.rs__single-value')!.getBoundingClientRect();
      const text = button
        .closest('.relationship--single-value__label-text')!
        .querySelector('.relationship--single-value__text')!
        .getBoundingClientRect();

      const box = button.getBoundingClientRect();
      const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);

      return {
        arrowBesideLastLine: Math.abs(box.bottom - text.bottom) <= 4,
        arrowTakesTaps: button.contains(hit),
        insideRow: value.bottom <= row.bottom,
        wraps: text.height > 24,
      };
    });

  const fitting = { arrowBesideLastLine: true, arrowTakesTaps: true, insideRow: true, wraps: true };

  await expect.poll(fits).toEqual(fitting);

  await page.setViewportSize({ width: 375, height: 844 });
  await page.reload();
  await expect(panelTitle(page)).toHaveValue(a.title);
  await expect(panel(page)).toHaveAttribute('data-layout', 'sheet');

  await panel(page).evaluate((node) =>
    Promise.all(node.getAnimations({ subtree: true }).map((animation) => animation.finished)),
  );

  await expect.poll(clipped).toEqual([]);
  await expect.poll(fits).toEqual(fitting);
});

async function createDoc(page: Page, collection: string, data: Record<string, unknown>) {
  const response = await page.request.post(`/api/${collection}`, { data });

  expect(response.ok(), await response.text()).toBe(true);
  const { doc } = (await response.json()) as { doc: { id: number } };
  createdUrls.unshift(`/api/${collection}/${doc.id}`);

  return doc;
}

async function longValues(page: Page) {
  const person = await createDoc(page, 'users', {
    email: `panel-spec-${Date.now()}@example.com`,
    name: 'Bartholomew Alexandria Featherstonehaugh-Wolfeschlegelsteinhausen',
    password: 'panel-spec-password',
  });

  const company = await createDoc(page, 'companies', {
    lifecycle: 'prospect',
    name: `${prefix} Northwind Consolidated Holdings International Group`,
  });

  const first = await createDoc(page, 'contacts', {
    company: company.id,
    name: 'Maximiliana Konstantinopoulou-Vanderbilt-Rothschild',
  });

  const second = await createDoc(page, 'contacts', { name: 'Supercalifragilisticexpialidocious' });

  const deal = await createDoc(page, 'deals', {
    company: company.id,
    contact: first.id,
    name: `${prefix} Lumen Labs enterprise renewal for the whole regional sales team`,
    owner: person.id,
    stage: 'negotiation',
  });

  const task = await createTask(page, 'long values', {
    assignee: person.id,
    contact: first.id,
    deal: deal.id,
  });

  const empty = await createTask(page, 'empty values');

  const activity = await createDoc(page, 'activities', {
    contacts: [first.id, second.id],
    deal: deal.id,
    owner: person.id,
    start: new Date().toISOString(),
    title: `${prefix} many contacts`,
    type: 'meeting',
  });

  return {
    records: [
      `/collections/tasks?record=${task.id}`,
      `/collections/tasks?record=${empty.id}`,
      `/collections/activities?record=${activity.id}`,
      `/collections/contacts?record=${first.id}`,
      `/collections/companies?record=${company.id}`,
      `/collections/deals?record=${deal.id}`,
    ],
    task,
  };
}

async function openRecord(page: Page, path: string) {
  await page.goto(path);
  await expect(panelTitle(page)).toBeVisible();

  await panel(page).evaluate((node) =>
    Promise.allSettled(
      node.getAnimations({ subtree: true }).map((animation) => animation.finished),
    ),
  );

  await expect(
    panel(page).locator('.fb-record-panel-properties__row', { hasText: /Loading/ }),
  ).toHaveCount(0);
}

const emptyPersonBesideAssignToMeIsTheOwnersLayoutCall = '.fb-panel-person .rs__placeholder';

const valueProblems = (page: Page) =>
  panel(page)
    .locator('.fb-record-panel__layer .fb-record-panel-properties__row')
    .evaluateAll(
      (rows, leftOut) =>
        rows.flatMap((row) => {
          const box = row.getBoundingClientRect();
          const label = row.querySelector('.field-label, label')?.textContent?.trim();

          return [...row.querySelectorAll('*')].flatMap((element) => {
            const shown = element.getBoundingClientRect();
            const style = getComputedStyle(element);

            if (
              !shown.height ||
              style.visibility === 'hidden' ||
              element.closest(
                '.rs__menu, .rs__input-container, .rs__indicators, .relationship-add-new',
              )
            ) {
              return [];
            }

            const cut =
              !element.closest(leftOut) &&
              element.children.length === 0 &&
              element.textContent?.trim() &&
              element.clientWidth > 1 &&
              element.scrollWidth > element.clientWidth + 1 &&
              style.overflow !== 'visible';

            const pill = element.closest('.rs__multi-value')?.getBoundingClientRect();

            return [
              ...(cut ? [`${label}: cut`] : []),
              ...(shown.bottom > box.bottom + 1 ? [`${label}: below its row`] : []),
              ...(shown.right > box.right + 1 ? [`${label}: past its row`] : []),
              ...(pill && shown.bottom > pill.bottom + 1 ? [`${label}: out of its pill`] : []),
            ];
          });
        }),
      emptyPersonBesideAssignToMeIsTheOwnersLayoutCall,
    )
    .then((problems) => [...new Set(problems)]);

const longOptionLabels = (page: Page) =>
  panel(page)
    .locator('.fb-record-panel__layer .fb-record-panel-properties__row .fb-option-pill')
    .evaluateAll((pills) => {
      for (const pill of pills) pill.textContent = 'An unusually long option label that runs on';
    });

const tapsMissed = (page: Page) =>
  panel(page)
    .locator(
      '.fb-record-panel__layer .fb-record-panel-properties__row :is(.fb-panel-open, .rs__multi-value__remove)',
    )
    .evaluateAll((buttons) =>
      buttons.flatMap((button) => {
        const box = button.getBoundingClientRect();
        const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
        const chip = button.closest('.rs__multi-value');
        const text = chip?.querySelector('.relationship--multi-value-label__text');
        const beside =
          !text ||
          !button.classList.contains('rs__multi-value__remove') ||
          (box.left >= text.getBoundingClientRect().right - 1 &&
            box.top < text.getBoundingClientRect().bottom &&
            box.bottom > text.getBoundingClientRect().top);

        return [
          ...(button.contains(hit) ? [] : [`${button.getAttribute('aria-label')}: tap missed`]),
          ...(beside ? [] : [`${button.getAttribute('aria-label')}: not beside its text`]),
        ];
      }),
    );

for (const width of [430, 700]) {
  test(`wraps long values on a ${width} px phone sheet`, async ({ page }) => {
    const { task } = await longValues(page);

    await page.setViewportSize({ width, height: 900 });
    await openRecord(page, `${list}&record=${task.id}`);
    await expect(panel(page)).toHaveAttribute('data-layout', 'sheet');
    await expect(panel(page).locator('.fb-panel-person__name')).toBeVisible();

    await expect.poll(() => valueProblems(page)).toEqual([]);
  });
}

test('wraps long hasMany relationship values in a panel narrower than 420 px', async ({ page }) => {
  const { records } = await longValues(page);

  await page.setViewportSize({ width: 1000, height: 900 });
  await openRecord(page, records[2]);
  expect((await panel(page).boundingBox())!.width).toBeLessThan(420);
  await expect(panel(page).getByRole('button', { name: /^Open Maximiliana/ })).toBeVisible();

  await expect.poll(() => valueProblems(page)).toEqual([]);
  await expect.poll(() => tapsMissed(page)).toEqual([]);
});

test('every kind of long value wraps in a narrow panel and on the phone sheet at any width', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const { records } = await longValues(page);

  for (const width of [1000, 375, 430, 700]) {
    await page.setViewportSize({ width, height: 900 });

    for (const path of records) {
      await openRecord(page, path);

      await expect
        .poll(
          async () => {
            await longOptionLabels(page);

            return valueProblems(page);
          },
          { message: `${path} at ${width}` },
        )
        .toEqual([]);

      await expect.poll(() => tapsMissed(page), { message: `${path} at ${width}` }).toEqual([]);
    }
  }
});

test('rows in a panel 420 px and wider stay 36 px', async ({ page }) => {
  const { records } = await longValues(page);

  await page.setViewportSize({ width: 1440, height: 900 });

  for (const path of records) {
    await openRecord(page, path);

    const heights = () =>
      panel(page)
        .locator('.fb-record-panel__layer .fb-record-panel-properties__row')
        .evaluateAll((rows) => [
          ...new Set(rows.map((row) => Math.round(row.getBoundingClientRect().height))),
        ]);

    await expect.poll(heights, { message: path }).toEqual([36]);
  }
});

test('marks a record complete, and the header pins and shows the title after scrolling', async ({
  page,
}) => {
  const a = await createTask(page, 'done A');
  await page.setViewportSize({ width: 1440, height: 480 });
  await page.goto(board);
  await openOnBoard(page, a);

  const complete = page.locator('.fb-record-panel-header__complete');
  await complete.click();
  await expect(complete).toHaveAttribute('aria-pressed', 'true');
  await expect(card(page, a)).toHaveClass(/fb-record--done/);
  const saved = await page.request.get(`/api/tasks/${a.id}`);
  expect(((await saved.json()) as { completed: boolean }).completed).toBe(true);

  const header = page.locator('.fb-record-panel-header');
  await expect(header.locator('.fb-side-panel-bar__title')).toHaveCount(0);
  await page.locator('.fb-record-panel__body').evaluate((body) => body.scrollTo(0, 120));
  await expect(header.locator('.fb-side-panel-bar__title')).toHaveText(a.title);
  const box = await header.boundingBox();
  const body = await page.locator('.fb-record-panel__body').boundingBox();
  expect(Math.round(box!.y + box!.height)).toBeLessThanOrEqual(Math.round(body!.y));
});

test('copies a link, opens the full page, duplicates and deletes', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const a = await createTask(page, 'actions A');
  await page.goto(board);
  await openOnBoard(page, a);

  await panel(page).getByRole('button', { name: 'More options' }).click();
  await page.getByRole('menuitem', { name: 'Copy link' }).click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(new URL(copied).searchParams.get('record')).toBe(String(a.id));
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(panel(page).getByRole('button', { name: 'More options' })).toBeFocused();
  await panel(page).getByRole('button', { name: 'More options' }).click();
  await page.locator('#action-panel-duplicate').click();
  await expect.poll(() => recordParam(page)).not.toBe(String(a.id));
  const copyId = Number(recordParam(page));
  created.push(copyId);
  await expect(card(page, a)).toHaveCount(2);
  await expect(page.getByRole('menu')).toHaveCount(0);

  await panel(page).getByRole('button', { name: 'More options' }).click();
  await page.locator('#action-panel-delete').click();

  await expect(page.locator('#fb-record-panel-delete-tasks')).toHaveCount(0);
  await expect(panel(page)).toHaveCount(0);
  await expect(card(page, a)).toHaveCount(1);
  await expect
    .poll(async () => (await page.request.get(`/api/tasks/${copyId}`)).status())
    .toBe(404);

  await openOnBoard(page, a);
  await page.getByRole('button', { name: 'Open full page' }).click();
  await expect(page).toHaveURL(new RegExp(`/collections/tasks/${a.id}$`));
});

test('deleting from the panel in a collection without trash asks first, and Cancel keeps it', async ({
  page,
}) => {
  const response = await page.request.post('/api/contacts', {
    data: { name: `${prefix} contact` },
  });

  const { doc } = (await response.json()) as { doc: { id: number } };

  await page.goto(`/collections/contacts?record=${doc.id}`);
  await expect(panelTitle(page)).toHaveValue(`${prefix} contact`);
  await panel(page).getByRole('button', { name: 'More options' }).click();
  await page.locator('#action-panel-delete').click();

  const confirm = page.locator('#fb-record-panel-delete-contacts');

  await expect(confirm).toContainText('Are you sure');
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  await expect(confirm).toBeHidden();
  expect((await page.request.get(`/api/contacts/${doc.id}`)).status()).toBe(200);

  await panel(page).getByRole('button', { name: 'More options' }).click();
  await page.locator('#action-panel-delete').click();
  await confirm.getByRole('button', { name: 'Delete' }).click();

  await expect(panel(page)).toHaveCount(0);
  await expect
    .poll(async () => (await page.request.get(`/api/contacts/${doc.id}`)).status())
    .toBe(404);
});

test('resizes between 400 and 960 px and remembers the width', async ({ page }) => {
  const a = await createTask(page, 'resize A');
  await page.goto(board);
  await openOnBoard(page, a);
  await expect(panel(page)).toHaveCSS('width', '560px');

  await panel(page).evaluate((node) =>
    Promise.all(node.getAnimations({ subtree: true }).map((animation) => animation.finished)),
  );

  const handle = page.locator('.fb-record-panel__resize');
  const box = (await handle.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + 200);
  await page.mouse.down();
  await page.mouse.move(box.x - 800, box.y + 200, { steps: 8 });
  await page.mouse.up();
  await expect(panel(page)).toHaveCSS('width', '960px');

  await page.reload();
  await expect(panelTitle(page)).toHaveValue(a.title);
  await expect(panel(page)).toHaveCSS('width', '960px');
});

test('opens as a full-width sheet on a phone with no sideways scroll', async ({ page }) => {
  const a = await createTask(page, 'narrow A');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${board}&record=${a.id}`);
  await expect(panelTitle(page)).toHaveValue(a.title);
  await expect(panel(page)).toHaveAttribute('data-layout', 'sheet');

  await expect.poll(async () => (await panel(page).boundingBox())?.y).toBe(12);
  expect(await panel(page).boundingBox()).toMatchObject({ height: 832, width: 390, x: 0 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test.describe('on a touch phone', () => {
  test.use({ hasTouch: true });

  test('the sheet header buttons keep their 32 px look and take taps over 44 px', async ({
    page,
  }) => {
    const a = await createTask(page, 'sheet buttons');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${board}&record=${a.id}`);
    await expect(panelTitle(page)).toHaveValue(a.title);
    await expect(panel(page)).toHaveAttribute('data-layout', 'sheet');

    await panel(page).evaluate((node) =>
      Promise.all(node.getAnimations({ subtree: true }).map((animation) => animation.finished)),
    );

    const measured = await page.evaluate(() => {
      const header = document.querySelector('.fb-record-panel-header')!;
      const bar = header.querySelector('.fb-side-panel-bar')!.getBoundingClientRect();

      const buttons = {
        close: '[aria-label="Close"]',
        complete: '.fb-record-panel-header__complete',
        more: '[aria-label="More options"]',
      };

      return {
        barHeight: bar.height,
        buttons: Object.fromEntries(
          Object.entries(buttons).map(([name, selector]) => {
            const button = header.querySelector(selector)!;
            const box = button.getBoundingClientRect();
            const middleX = box.x + box.width / 2;
            const middleY = box.y + box.height / 2;

            const probes = {
              above: [middleX, box.top - 5],
              below: [middleX, box.bottom + 5],
              left: [box.left - 5, middleY],
              right: [box.right + 5, middleY],
            };

            const hits = Object.fromEntries(
              Object.entries(probes).map(([side, [x, y]]) => {
                const inBar = x >= bar.left && x < bar.right && y >= bar.top && y < bar.bottom;

                return [
                  side,
                  inBar ? document.elementFromPoint(x, y)?.closest(selector) === button : 'outside',
                ];
              }),
            );

            return [name, { height: box.height, hits, width: box.width }];
          }),
        ),
      };
    });

    const everySide = { above: true, below: true, left: true, right: true };

    expect(measured).toEqual({
      barHeight: 53,
      buttons: {
        close: { height: 32, hits: everySide, width: 32 },
        complete: { height: 32, hits: everySide, width: 32 },
        more: { height: 32, hits: everySide, width: 32 },
      },
    });

    const withoutSlide = await page.evaluate(() => {
      const header = document.querySelector('.fb-record-panel-header')!;
      const middle = header.getBoundingClientRect();

      return ['[aria-label="Close"]', '[aria-label="More options"]'].map((selector) => {
        const button = header.querySelector(selector)!;
        button.classList.remove('fb-slide-up-1');
        const box = button.getBoundingClientRect();
        const near = document.elementFromPoint(box.x + box.width / 2, box.top - 5);
        const far = document.elementFromPoint(middle.x + middle.width / 2, box.y + box.height / 2);

        return {
          far: far?.closest(selector) === button,
          near: near?.closest(selector) === button,
          position: getComputedStyle(button).position,
        };
      });
    });

    expect(withoutSlide).toEqual([
      { far: false, near: true, position: 'relative' },
      { far: false, near: true, position: 'relative' },
    ]);

    const close = (await panel(page)
      .getByRole('button', { exact: true, name: 'Close' })
      .boundingBox())!;

    await page.touchscreen.tap(close.x + close.width / 2, close.y - 5);
    await expect(panel(page)).toHaveCount(0);
  });
});

test('the panel create form switches to the record it saved', async ({ page }) => {
  const seed = await createTask(page, 'create seed');
  await page.goto(board);
  await openOnBoard(page, seed);

  await panel(page).getByRole('button', { name: 'More options' }).click();
  await page.locator('#action-panel-create').click();
  await expect(panelTitle(page)).toHaveValue('');
  await panelTitle(page).fill(`${prefix} created`);
  await page.locator('.fb-record-panel-header__save').click();

  await expect(page.locator('.frog-board__card', { hasText: `${prefix} created` })).toHaveCount(1);
  const found = await page.request.get(`/api/tasks?${filter}&limit=50`);
  const docs = ((await found.json()) as { docs: Task[] }).docs;
  created.push(...docs.filter((doc) => doc.title === `${prefix} created`).map((doc) => doc.id));
  await expect.poll(() => recordParam(page), { timeout: 10_000 }).not.toBeNull();
});

test('opens a related deal as a stacked panel and goes back to the task', async ({ page }) => {
  const response = await page.request.post('/api/deals', {
    data: { name: `${prefix} stacked deal`, stage: 'lead' },
  });

  expect(response.ok()).toBe(true);
  const deal = ((await response.json()) as { doc: { id: number } }).doc;
  createdDeals.push(deal.id);
  const task = await createTask(page, 'stacked task', { deal: deal.id });

  await page.goto(board);
  await openOnBoard(page, task);

  const open = panel(page).getByRole('button', { name: `Open ${prefix} stacked deal` });
  await expect(open).toHaveClass(/fb-panel-open/);
  await open.click();

  await expect(panelTitle(page)).toHaveValue(`${prefix} stacked deal`);
  await expect.poll(() => recordParam(page)).toBe(`deals:${deal.id}`);
  await expect(card(page, task)).not.toHaveClass(/fb-record--selected/);

  await panel(page)
    .getByRole('button', { name: `Back to ${task.title}` })
    .click();

  await expect(panelTitle(page)).toHaveValue(task.title);
  await expect.poll(() => recordParam(page)).toBe(String(task.id));
  await expect(card(page, task)).toHaveClass(/fb-record--selected/);

  await page.goto(`${board}&record=deals:${deal.id}`);
  await expect(panelTitle(page)).toHaveValue(`${prefix} stacked deal`);
  await expect(panel(page).getByRole('button', { name: /^Back to/ })).toHaveCount(0);
});

test('names the parent by its title at the third level and after going back', async ({ page }) => {
  const contactResponse = await page.request.post('/api/contacts', {
    data: { name: `${prefix} stacked contact` },
  });

  expect(contactResponse.ok()).toBe(true);
  const contact = ((await contactResponse.json()) as { doc: { id: number } }).doc;
  createdContacts.push(contact.id);

  const dealResponse = await page.request.post('/api/deals', {
    data: { contact: contact.id, name: `${prefix} deep deal`, stage: 'lead' },
  });

  expect(dealResponse.ok()).toBe(true);
  const deal = ((await dealResponse.json()) as { doc: { id: number } }).doc;
  createdDeals.push(deal.id);
  const task = await createTask(page, 'deep task', { deal: deal.id });
  const back = (name: string) => panel(page).getByRole('button', { name: `Back to ${name}` });

  await page.goto(board);
  await openOnBoard(page, task);

  await panel(page)
    .getByRole('button', { name: `Open ${prefix} deep deal` })
    .click();

  await expect(panelTitle(page)).toHaveValue(`${prefix} deep deal`);
  await expect(back(task.title)).toBeVisible();

  await panel(page)
    .getByRole('button', { name: `Open ${prefix} stacked contact` })
    .click();

  await expect(panelTitle(page)).toHaveValue(`${prefix} stacked contact`);
  await expect(back(`${prefix} deep deal`)).toBeVisible();

  await back(`${prefix} deep deal`).click();
  await expect(panelTitle(page)).toHaveValue(`${prefix} deep deal`);
  await back(task.title).click();
  await expect(panelTitle(page)).toHaveValue(task.title);

  await panel(page)
    .getByRole('button', { name: `Open ${prefix} deep deal` })
    .click();

  await expect(panelTitle(page)).toHaveValue(`${prefix} deep deal`);
  await expect(back(task.title)).toBeVisible();
});

async function routePanelRender(page: Page, handle: (route: Route) => Promise<void>) {
  await page.route('**/*', async (route) => {
    const request = route.request();

    if (
      request.method() === 'POST' &&
      request.postData()?.includes('frogbot-render-record-panel')
    ) {
      await handle(route);

      return;
    }

    await route.fallback();
  });
}

test('a slow first open shows the frame at once, then the skeleton with the card title', async ({
  page,
}) => {
  const a = await createTask(page, 'slow open');
  let release = () => {};

  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });

  await page.goto(board);

  await routePanelRender(page, async (route) => {
    await gate;
    await route.fallback();
  });

  await card(page, a).click();
  const close = panel(page).getByRole('button', { name: 'Close' });
  await expect(close).toBeVisible({ timeout: 100 });
  await expect(panel(page).locator('.fb-record-panel-skeleton__title')).toHaveText(a.title);
  await expect(panel(page).locator('.fb-skeleton').first()).toBeVisible({ timeout: 400 });
  await expect(panel(page).getByText(/loading/i)).toHaveCount(0);
  release();
  await expect(panelTitle(page)).toHaveValue(a.title);
  await expect(panel(page).locator('.fb-record-panel-skeleton')).toHaveCount(0);
});

test('switching keeps the current record readable under a progress bar', async ({ page }) => {
  const a = await createTask(page, 'keep A');
  const b = await createTask(page, 'keep B');
  await page.goto(board);
  await openOnBoard(page, a);

  let release = () => {};

  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });

  await routePanelRender(page, async (route) => {
    await gate;
    await route.fallback();
  });

  await card(page, b).click();
  await expect(panel(page).locator('.fb-record-panel__progress')).toBeVisible();
  await expect(panelTitle(page)).toHaveValue(a.title);
  await expect(panel(page).locator('.fb-record-panel-skeleton')).toHaveCount(0);
  release();
  await expect(panelTitle(page)).toHaveValue(b.title);
  await expect(panel(page).locator('.fb-record-panel__progress')).toHaveCount(0);
});

test('a load error stays in the panel with Retry and keeps ?record=', async ({ page }) => {
  const a = await createTask(page, 'load error');
  let fail = true;
  await page.goto(board);

  await routePanelRender(page, async (route) => {
    if (fail) await route.fulfill({ body: 'boom', status: 500 });
    else await route.fallback();
  });

  await card(page, a).click();
  await expect(panel(page).getByText("Couldn't load this task")).toBeVisible();
  expect(recordParam(page)).toBe(String(a.id));

  fail = false;
  await panel(page).getByRole('button', { name: 'Retry' }).click();
  await expect(panelTitle(page)).toHaveValue(a.title);
});

test('a missing record says so in the panel, and Close closes it', async ({ page }) => {
  await page.goto(`${list}&record=999999`);

  await expect(
    panel(page).getByText("This task was deleted or you don't have access."),
  ).toBeVisible();
  expect(recordParam(page)).toBe('999999');

  await panel(page)
    .locator('.fb-record-panel-message')
    .getByRole('button', { name: 'Close' })
    .click();

  await expect(panel(page)).toHaveCount(0);
});

test('offline, the panel shows a banner and its fields can’t be edited', async ({
  page,
  context,
}) => {
  const a = await createTask(page, 'offline');
  await page.goto(board);
  await openOnBoard(page, a);

  await context.setOffline(true);
  await expect(panel(page).getByText("You're offline. Changes can't be saved.")).toBeVisible();
  await expect(panel(page).locator('.fb-record-panel__layer')).toHaveAttribute('inert', '');

  await context.setOffline(false);
  await expect(panel(page).getByText("You're offline.")).toHaveCount(0);
  await expect(panel(page).locator('.fb-record-panel__layer')).not.toHaveAttribute('inert', '');
});

test('opening the panel requests nothing that 404s', async ({ page }) => {
  const a = await createTask(page, 'no 404');
  const missing: string[] = [];

  page.on('response', (response) => {
    if (response.status() === 404) missing.push(response.url());
  });

  await page.goto(board);
  await openOnBoard(page, a);

  expect(missing).toEqual([]);
});
