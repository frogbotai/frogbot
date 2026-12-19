import path from 'node:path';

import { expect, type Locator, type Page, test } from '@playwright/test';

const created: number[] = [];
const contacts: number[] = [];
const shots = process.env.RECORD_PANEL_BODY_DIR;

const panel = (page: Page) => page.locator('.fb-record-panel');
const bar = (page: Page) => page.locator('.fb-record-panel-header');
const title = (page: Page) => page.locator('.fb-record-panel__layer .fb-record-panel-title__input');
const subtasks = (page: Page) => panel(page).locator('.fb-panel-join');
const row = (page: Page, name: string) =>
  panel(page).locator('.fb-record-panel-properties__row', {
    has: page.locator(`#field-${name}, [id^="field-${name}"]`),
  });

async function todo(page: Page, data: Record<string, unknown>) {
  const response = await page.request.post('/api/todos', { data });
  expect(response.ok()).toBe(true);
  const { doc } = (await response.json()) as { doc: { id: number } };
  created.push(doc.id);

  return doc.id;
}

async function readTodo(page: Page, id: number) {
  const response = await page.request.get(`/api/todos/${id}?depth=0`);

  return (await response.json()) as { done?: boolean; parent?: number; title: string };
}

async function openTodo(page: Page, id: number, name: string) {
  await page.goto(`/collections/todos?record=${id}`);
  await expect(title(page)).toHaveValue(name);
}

async function styleOf(locator: Locator) {
  return locator.evaluate((node) => {
    const style = getComputedStyle(node);

    return { background: style.backgroundColor, border: style.borderTopColor };
  });
}

async function shoot(page: Page, name: string) {
  if (!shots) return;
  const clip = (await panel(page).boundingBox())!;
  await page.screenshot({ clip, path: path.join(shots, `${name}.png`) });
}

const transparent = 'rgba(0, 0, 0, 0)';

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
});

test.afterEach(async ({ page }) => {
  for (const id of created.splice(0).reverse()) await page.request.delete(`/api/todos/${id}`);

  for (const id of contacts.splice(0)) await page.request.delete(`/api/contacts/${id}`);
});

test('property values are flat at rest, filled on hover, editable on click, and show errors', async ({
  page,
}) => {
  const id = await todo(page, { estimate: 3, title: 'Flat rows' });
  await openTodo(page, id, 'Flat rows');

  const estimate = row(page, 'estimate').locator('.form-input-group');
  const due = row(page, 'due').locator('#field-due');
  await page.mouse.move(0, 0);
  expect(await styleOf(estimate)).toEqual({ background: transparent, border: transparent });
  expect(await styleOf(due)).toEqual({ background: transparent, border: transparent });
  await expect(row(page, 'owner').locator('.relationship-add-new')).toBeHidden();
  await expect(row(page, 'estimate').locator('.input-stepper')).toBeHidden();
  await shoot(page, 'flat-rest');

  await estimate.hover();
  await expect.poll(async () => (await styleOf(estimate)).background).not.toBe(transparent);
  expect((await styleOf(estimate)).border).toBe(transparent);
  await expect(row(page, 'estimate').locator('.input-stepper')).toBeVisible();
  await shoot(page, 'flat-hover');

  const priority = row(page, 'priority');
  await priority.locator('#field-priority').click();
  await page.locator('.fb-option-menu').getByRole('option', { name: 'high' }).click();
  await expect(priority.locator('#field-priority')).toHaveText('high');

  await estimate.locator('input').fill('-1');
  await bar(page).getByRole('button', { name: 'Save' }).click();
  await expect(row(page, 'estimate').locator('.field-type.error')).toBeVisible();
  expect((await styleOf(estimate)).border).not.toBe(transparent);
  await shoot(page, 'flat-error');
});

test('the done field is left out of the panel body, and Mark complete sets it', async ({
  page,
}) => {
  const id = await todo(page, { title: 'No double checkbox' });
  await openTodo(page, id, 'No double checkbox');

  await expect(panel(page).locator('#field-done')).toHaveCount(0);
  await bar(page).getByRole('button', { name: 'Mark complete' }).click();
  await expect.poll(async () => (await readTodo(page, id)).done).toBe(true);
});

test('subtasks: listed, opened in place with a way back, added inline with +, and checked in place', async ({
  page,
}) => {
  const parent = await todo(page, { title: 'Budget feature' });
  const child = await todo(page, { parent, title: 'Spec the cap rules' });

  await openTodo(page, parent, 'Budget feature');
  await expect(subtasks(page).getByRole('heading', { name: 'Subtasks' })).toBeVisible();
  await expect(subtasks(page).locator('.fb-panel-join__title')).toHaveText(['Spec the cap rules']);
  await expect(panel(page).locator('.relationship-table')).toHaveCount(0);
  await shoot(page, 'subtasks');

  await subtasks(page).getByRole('button', { name: 'Spec the cap rules' }).click();
  await expect(title(page)).toHaveValue('Spec the cap rules');
  const back = bar(page).getByRole('button', { name: 'Back to Budget feature' });
  await expect(back).toBeVisible();

  await back.click();
  await expect(title(page)).toHaveValue('Budget feature');

  await subtasks(page).getByRole('button', { name: 'Mark complete' }).click();
  await expect(subtasks(page).getByRole('button', { name: 'Completed' })).toBeVisible();
  await expect.poll(async () => (await readTodo(page, child)).done).toBe(true);

  await subtasks(page).getByRole('button', { name: 'Add todo' }).click();

  const draft = subtasks(page).getByRole('textbox', { name: 'New todo name' });
  await expect(draft).toBeFocused();
  await draft.fill('Price the tiers');
  await draft.press('Enter');
  await expect(draft).toHaveValue('');
  await expect(title(page)).toHaveValue('Budget feature');

  await expect(subtasks(page).locator('.fb-panel-join__title')).toHaveText([
    'Spec the cap rules',
    'Price the tiers',
  ]);

  const { docs } = (await (
    await page.request.get(`/api/todos?where[title][equals]=Price%20the%20tiers&depth=0`)
  ).json()) as { docs: { id: number; parent?: number }[] };

  created.push(docs[0].id);
  expect(docs[0].parent).toBe(parent);
});

test('subtasks stay a section after the parent is saved', async ({ page }) => {
  const parent = await todo(page, { title: 'Saved parent' });
  await todo(page, { parent, title: 'Still listed' });

  await openTodo(page, parent, 'Saved parent');
  await panel(page).locator('#field-notes').fill('Changed');
  await bar(page).getByRole('button', { name: 'Save' }).click();
  await expect(bar(page).locator('.fb-record-panel-header__save')).toHaveCount(0);

  await expect(subtasks(page).getByRole('button', { name: 'Still listed' })).toBeVisible();
  await expect(panel(page).locator('.relationship-table')).toHaveCount(0);
});

test('the edit page keeps Payload’s join table', async ({ page }) => {
  const parent = await todo(page, { title: 'Edit page parent' });
  await todo(page, { parent, title: 'Edit page child' });

  await page.goto(`/collections/todos/${parent}`);
  await expect(page.locator('.relationship-table')).toBeVisible();
  await expect(page.locator('.fb-panel-join')).toHaveCount(0);
});

test('an auth record opens with the header first, then the Account card, then the fields', async ({
  page,
}) => {
  const { user } = (await (await page.request.get('/api/users/me')).json()) as {
    user: { id: number };
  };

  await page.goto(`/collections/users?record=${user.id}`);

  const card = panel(page).locator('.collection-edit__auth');
  const fields = panel(page).locator('.document-fields__fields');
  await expect(card).toBeVisible();

  const top = async (locator: Locator) => (await locator.boundingBox())!.y;
  const body = (await panel(page).locator('.fb-record-panel__body').boundingBox())!;
  expect(await top(bar(page))).toBeLessThan(body.y);
  expect(await top(bar(page))).toBeLessThan(await top(card));
  expect(await top(card)).toBeLessThan(await top(fields));
  await shoot(page, 'auth-order');

  await expect(card.locator('#field-email')).toBeEditable();
  await expect(card.getByRole('button', { name: 'Force unlock' })).toBeEnabled();
  await card.getByRole('button', { name: 'Change password' }).click();
  await expect(card.locator('#field-password')).toBeVisible();
  expect(await top(card.locator('#field-password'))).toBeLessThan(await top(fields));
});

test('a record without auth keeps the panel blocks in DOM order', async ({ page }) => {
  const id = await todo(page, { title: 'No auth' });
  await openTodo(page, id, 'No auth');

  const display = await panel(page)
    .locator('.document-fields__edit')
    .evaluate((node) => getComputedStyle(node).display);

  expect(display).toBe('block');
});

test('the header sits above the scrolling body, outside what Payload renders', async ({ page }) => {
  const id = await todo(page, { title: 'Pinned header' });
  await openTodo(page, id, 'Pinned header');

  await expect(panel(page).locator('.fb-record-panel__header .fb-record-panel-header')).toHaveCount(
    1,
  );
  await expect(panel(page).locator('.fb-record-panel__body .fb-record-panel-header')).toHaveCount(
    0,
  );

  const before = (await bar(page).boundingBox())!.y;

  await panel(page)
    .locator('.fb-record-panel__body')
    .evaluate((node) => node.scrollTo({ top: node.scrollHeight }));

  expect((await bar(page).boundingBox())!.y).toBe(before);
  await shoot(page, 'scrolled');

  await title(page).fill('Pinned header saved');
  await bar(page).locator('.fb-record-panel-header__save').click();
  await expect.poll(async () => (await readTodo(page, id)).title).toBe('Pinned header saved');
});

test('Esc leaves the title first and keeps the panel, a second Esc closes it through the leave guard', async ({
  page,
}) => {
  const id = await todo(page, { title: 'Budget feature' });

  await openTodo(page, id, 'Budget feature');
  await title(page).click();
  await title(page).press('End');
  await page.keyboard.type(' v2');
  await page.keyboard.press('Escape');

  await expect(panel(page)).toBeVisible();
  await expect(title(page)).toHaveValue('Budget feature v2');
  expect(await page.evaluate(() => document.activeElement?.matches('.fb-record-panel'))).toBe(true);

  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Leave anyway' }).click();
  await expect(panel(page)).toHaveCount(0);
});

test('Create new focuses the title, keeps what is typed at once, and Enter saves', async ({
  page,
}) => {
  const id = await todo(page, { title: 'Budget feature' });

  await openTodo(page, id, 'Budget feature');
  await bar(page).getByRole('button', { name: 'More options' }).click();
  await page.getByRole('menuitem', { name: 'Create New' }).click();
  await page.keyboard.type('Hello');

  await expect(title(page)).toHaveValue('Hello');
  await expect(title(page)).toBeFocused();
  await shoot(page, 'create-focus');

  await page.keyboard.press('Enter');
  await expect(page).not.toHaveURL(new RegExp(`record=${id}(&|$)`));
  await expect(page).toHaveURL(/record=\d+/);
  await expect(title(page)).toBeFocused();
  created.push(Number(new URL(page.url()).searchParams.get('record')));
});

const labels = (page: Page) =>
  panel(page).locator(
    '.fb-record-panel-properties__row .field-type > .field-label, .fb-record-panel-properties__row .field-type > label',
  );

test('rows are 36 px with no gap, and the labels share one column sized to the longest label', async ({
  page,
}) => {
  const id = await todo(page, { title: 'Compact rows' });
  await openTodo(page, id, 'Compact rows');

  const rows = panel(page).locator('.fb-record-panel-properties__row:not(:empty)');
  await expect(rows.first()).toBeVisible();
  const boxes = await rows.evaluateAll((nodes) =>
    nodes.map((node) => node.getBoundingClientRect()).map(({ height, y }) => ({ height, y })),
  );

  for (const box of boxes) expect(box.height).toBe(36);

  expect(boxes[4].y + boxes[4].height - boxes[0].y).toBeLessThanOrEqual(190);

  const columns = await labels(page).evaluateAll((nodes) =>
    nodes.map((node) => Math.round(node.getBoundingClientRect().x)),
  );

  expect(new Set(columns).size).toBe(1);

  const values = await rows.evaluateAll((nodes) =>
    nodes.map((node) => {
      const value = node.querySelector('.field-type > :not(.field-label, label)');

      return Math.round(value!.getBoundingClientRect().x);
    }),
  );

  expect(new Set(values).size).toBe(1);
  const gutter = values[0] - columns[0];
  expect(gutter).toBeGreaterThanOrEqual(88);
  expect(gutter).toBeLessThanOrEqual(140 + 12);
  await shoot(page, 'rows-compact');
});

test('short fields show as rows after the pinned ones, long fields stay sections', async ({
  page,
}) => {
  const id = await todo(page, {
    label: 'bug',
    notes: 'Long text',
    stage: 'in-review',
    title: 'Auto rows',
  });

  await openTodo(page, id, 'Auto rows');

  const names = ['priority', 'due', 'owner', 'estimate', 'stage', 'label', 'parent'];
  const tops: number[] = [];

  for (const name of names) tops.push((await row(page, name).boundingBox())!.y);

  expect(tops).toEqual([...tops].sort((a, b) => a - b));
  await expect(panel(page).locator('.fb-record-panel-properties__row:not(:empty)')).toHaveCount(7);

  await expect(panel(page).locator('.fb-record-panel-properties #field-notes')).toHaveCount(0);
  await expect(panel(page).locator('.document-fields__edit #field-notes')).toBeVisible();
  await expect(subtasks(page)).toBeVisible();
  await expect(panel(page).locator('#field-stage')).toHaveCount(1);
});

test('a colored select reads as its pill, and its picker lists pills with a check on the current one', async ({
  page,
}) => {
  const id = await todo(page, { label: 'bug', stage: 'in-review', title: 'Pills' });
  await openTodo(page, id, 'Pills');

  const stage = row(page, 'stage');
  await expect(stage.locator('.fb-option-pill--purple')).toHaveText('In review');
  await shoot(page, 'pill-rest');

  await stage.locator('#field-stage').click();
  const menu = page.locator('.fb-option-menu');

  await expect(menu.locator('.fb-option-pill')).toHaveText([
    'To do',
    'In progress',
    'In review',
    'Done',
  ]);
  await expect(
    menu.getByRole('option').filter({ has: page.locator('.fb-cell-menu__check') }),
  ).toHaveText('In review');

  await shoot(page, 'pill-picker');

  await page.keyboard.type('do');
  await expect(menu.locator('.fb-option-pill')).toHaveText(['To do', 'Done']);
  await page.keyboard.press('Enter');
  await expect(stage.locator('.fb-option-pill--gray')).toHaveText('To do');

  await bar(page).getByRole('button', { name: 'Save' }).click();

  await expect
    .poll(async () => ((await readTodo(page, id)) as { stage?: string }).stage)
    .toBe('todo');
});

test('only an optional select offers No value in its picker', async ({ page }) => {
  const id = await todo(page, { label: 'bug', stage: 'done', title: 'No value' });
  await openTodo(page, id, 'No value');

  await row(page, 'label').locator('#field-label').click();
  const menu = page.locator('.fb-option-menu');
  await expect(menu.getByRole('option').last()).toHaveText('No value');

  await row(page, 'stage').locator('#field-stage').click();
  await expect(menu).toHaveCount(1);
  await expect(menu.getByRole('option')).toHaveCount(4);
  await expect(menu.getByRole('option', { name: 'No value' })).toHaveCount(0);
});

test('past eight auto rows the rest wait behind "Show N more fields", remembered per user', async ({
  page,
}) => {
  const response = await page.request.post('/api/contacts', {
    data: {
      aVeryLongLabelForThisFieldNameHere: 'x',
      internalNotes: 'Panel never shows this',
      title: 'Many fields',
    },
  });

  const { doc } = (await response.json()) as { doc: { id: number } };
  contacts.push(doc.id);

  await page.request.post('/api/payload-preferences/collection-contacts-panel-rows', {
    data: { value: { open: false } },
  });

  await page.goto(`/collections/contacts?record=${doc.id}`);
  await expect(title(page)).toHaveValue('Many fields');

  const rows = panel(page).locator('.fb-record-panel-properties__row');
  await expect(rows).toHaveCount(8);
  const more = panel(page).getByRole('button', { name: 'Show 5 more fields' });
  await expect(more).toBeVisible();
  await expect(panel(page).locator('#field-internalNotes')).toHaveCount(0);
  await expect(panel(page).locator('.document-fields__edit #field-bio')).toBeVisible();
  await shoot(page, 'rows-more');

  await more.click();
  await expect(rows).toHaveCount(13);
  await expect(panel(page).locator('#field-address__street')).toBeVisible();
  const long = labels(page).filter({ hasText: 'A very long label' });
  await expect(long).toHaveAttribute('title', 'A very long label for this field');
  expect(await long.evaluate((node) => node.scrollWidth > node.clientWidth)).toBe(true);

  const x = (locator: Locator) => locator.evaluate((node) => node.getBoundingClientRect().x);
  const labelX = await x(long);

  for (const name of ['active', 'source']) {
    const label = row(page, name).locator('.field-label').first();
    await expect(label).toHaveAttribute('title', name === 'active' ? 'Active' : 'Source');
    expect(await x(label)).toBe(labelX);
  }

  expect(await x(row(page, 'active').locator('input[type="checkbox"]'))).toBeGreaterThan(
    labelX + 88,
  );
  expect(await x(row(page, 'source').locator('#field-source'))).toBeGreaterThan(labelX + 88);
  expect((await row(page, 'source').boundingBox())!.height).toBeLessThanOrEqual(36);
  await expect(panel(page).getByRole('button', { name: 'Show fewer fields' })).toBeVisible();

  await page.reload();
  await expect(title(page)).toHaveValue('Many fields');
  await expect(rows).toHaveCount(13);

  await page.goto(`/collections/contacts/${doc.id}`);
  await expect(page.locator('#field-internalNotes')).toHaveValue('Panel never shows this');
});

test('on a 390 px phone the labels are 96 px and a value shows in full', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const parent = await todo(page, { title: 'Website relaunch' });
  const id = await todo(page, { parent, stage: 'in-progress', title: 'Phone rows' });
  await openTodo(page, id, 'Phone rows');
  await page.mouse.move(0, 0);

  const value = row(page, 'parent').locator('.relationship--single-value__text');
  await expect(value).toHaveText('Website relaunch');
  expect(await value.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);

  const label = labels(page).first();
  const valueX = await row(page, 'parent')
    .locator('.field-type > :not(.field-label, label)')
    .evaluate((node) => node.getBoundingClientRect().x);

  const labelX = await label.evaluate((node) => node.getBoundingClientRect().x);
  expect(Math.round(valueX - labelX)).toBe(96 + 12);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await shoot(page, 'rows-phone');
});

const centre = (box: { height: number; y: number }) => box.y + box.height / 2;

function rowParts(page: Page, name: string, box: string, label?: string) {
  const line = label
    ? panel(page).locator('.fb-record-panel-properties__row', {
        has: page.locator('.field-label', { hasText: label }),
      })
    : row(page, name);

  return line.evaluate((node, value) => {
    const rect = (element: Element | null) => {
      const { height, x, y } = element!.getBoundingClientRect();

      return { height, x, y };
    };

    return {
      description: rect(node.querySelector('.field-description')),
      label: rect(
        node.querySelector('.field-type > .field-label, .checkbox-input__wrap > .field-label'),
      ),
      row: rect(node),
      value: rect(node.querySelector(value)),
    };
  }, box);
}

const described = [
  { box: '#field-page', name: 'page' },
  { box: '.checkbox-input__input', name: 'canMintKeys' },
  { box: '.fb-read-only__value', label: 'Minted By', name: 'mintedBy' },
];

async function expectDescribedRows(page: Page, name: string, height: number, style?: string) {
  const response = await page.request.post('/api/field-notes', {
    data: { page: '/pricing', title: name },
  });

  const { doc } = (await response.json()) as { doc: { id: number } };
  await page.goto(`/collections/field-notes?record=${doc.id}`);
  if (style) await page.addStyleTag({ content: style });
  await expect(title(page)).toHaveValue(name);
  await page.mouse.move(0, 0);
  await shoot(page, name.toLowerCase().replaceAll(' ', '-'));

  const column = (await row(page, 'section').locator('.field-type__wrap').boundingBox())!.x;

  for (const { box, label: text, name: field } of described) {
    const { description, label, row: line, value } = await rowParts(page, field, box, text);
    expect(Math.abs(centre(label) - centre(value)), field).toBeLessThanOrEqual(1);
    expect(description.y, field).toBeGreaterThanOrEqual(line.y + height / 2 + 15.5);
    expect(description.y, field).toBeLessThanOrEqual(line.y + height);
    expect(Math.abs(description.x - column), field).toBeLessThanOrEqual(1);
  }

  const plain = await row(page, 'section').evaluate((node) => {
    const top = node.getBoundingClientRect().y;
    const label = node.querySelector('.field-label')!.getBoundingClientRect();
    const value = node.querySelector('input')!.getBoundingClientRect();

    return {
      height: Math.round(node.getBoundingClientRect().height),
      label: Math.round(label.y + label.height / 2 - top),
      value: Math.round(value.y + value.height / 2 - top),
    };
  });

  expect(plain).toEqual({ height, label: height / 2, value: height / 2 });

  await page.request.delete(`/api/field-notes/${doc.id}`);
}

for (const width of [1280, 375]) {
  test(`at ${width} px a described field's label lines up with its input, with the description under it`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await expectDescribedRows(page, `Described ${width}`, 36);
  });
}

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true, isMobile: true });

  test("rows are 44 px and a described field's label still lines up with its input", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await expectDescribedRows(page, 'Described touch', 44);
  });
});

function rowInk(page: Page) {
  return panel(page).evaluate((node) => {
    const seen = (color: string) => color !== 'rgba(0, 0, 0, 0)' && color !== 'transparent';

    const left = (root: Element, skip = '') => {
      const xs: number[] = [];
      const walker = document.createTreeWalker(
        root,
        NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
        (at) =>
          skip && at instanceof Element && at.matches(skip)
            ? NodeFilter.FILTER_REJECT
            : NodeFilter.FILTER_ACCEPT,
      );

      for (let at: Node | null = walker.nextNode(); at; at = walker.nextNode()) {
        if (at instanceof Text) {
          if (!at.textContent?.trim()) continue;
          const range = document.createRange();
          range.selectNodeContents(at);
          xs.push(...[...range.getClientRects()].filter(({ width }) => width).map(({ x }) => x));
          continue;
        }

        if (!(at instanceof Element)) continue;
        const style = getComputedStyle(at);
        const box = at.getBoundingClientRect();
        if (style.visibility === 'hidden' || !box.width || !box.height) continue;
        const before = getComputedStyle(at, '::before');

        if (before.content !== 'none' && seen(before.borderLeftColor)) {
          xs.push(box.x + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft));
        }

        if (at instanceof HTMLInputElement && at.type !== 'checkbox') {
          if (at.value || at.placeholder) {
            xs.push(box.x + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft));
          }
        } else if (
          at.matches('svg, img') ||
          seen(style.backgroundColor) ||
          (parseFloat(style.borderLeftWidth) && seen(style.borderLeftColor))
        ) {
          xs.push(box.x);
        }
      }

      return Math.round(Math.min(...xs));
    };

    return [...node.querySelectorAll('.fb-record-panel-properties__row')].map((row) => {
      const description = row.querySelector('.field-description');

      const box = row.getBoundingClientRect();
      const under = description?.getBoundingClientRect();

      return {
        description: description ? left(description) : undefined,
        gap: under && {
          above: Math.round(under.top - box.top),
          below: Math.round(box.bottom - under.bottom),
        },
        height: Math.round(box.height),
        label: row.querySelector('.field-label, label')?.textContent?.trim(),
        value: left(row, '.field-label, label, .field-description'),
      };
    });
  });
}

for (const width of [1280, 375]) {
  test(`at ${width} px every value and description starts on one line, and described rows keep one rhythm`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const response = await page.request.post('/api/field-notes', {
      data: {
        due: '2026-12-24T12:00:00.000Z',
        page: '/pricing',
        stage: 'draft',
        title: 'Lined up',
      },
    });

    const { doc } = (await response.json()) as { doc: { id: number } };
    await page.goto(`/collections/field-notes?record=${doc.id}`);
    await expect(title(page)).toHaveValue('Lined up');
    await expect(row(page, 'section').locator('input')).toHaveAttribute(
      'placeholder',
      'No section',
    );

    await page.mouse.move(0, 0);

    const rows = await rowInk(page);

    expect(rows.map(({ label }) => label)).toEqual([
      'Page',
      'Can mint keys',
      'Minted By',
      'Section',
      'Stage',
      'Due',
      'Owner',
    ]);

    const [line] = rows.map(({ value }) => value);

    for (const { label, value } of rows) {
      expect(Math.abs(value - line), `${label} value`).toBeLessThanOrEqual(1);
    }

    const described = rows.filter(({ description }) => description !== undefined);

    for (const { description, label } of described) {
      expect(Math.abs(description! - line), `${label} description`).toBeLessThanOrEqual(1);
    }

    expect(described).toHaveLength(3);
    expect(new Set(described.map(({ gap }) => JSON.stringify(gap))).size).toBe(1);
    expect(
      rows.filter(({ description }) => description === undefined).map(({ height }) => height),
    ).toEqual([36, 36, 36, 36]);

    await page.request.delete(`/api/field-notes/${doc.id}`);
  });
}

test('in a narrow panel the label is level with the first line of a wrapped value', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 800 });
  const parent = await todo(page, {
    title: 'A very long parent title that has to wrap across two or three lines in a narrow panel',
  });

  const id = await todo(page, { parent, title: 'Wrapped first line' });
  await openTodo(page, id, 'Wrapped first line');
  await page.mouse.move(0, 0);
  const value = row(page, 'parent').locator('.relationship--single-value__text');
  await expect(value).toBeVisible();

  const { first, label, lines } = await row(page, 'parent').evaluate((node) => {
    const box = node.querySelector('.field-label')!.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(node.querySelector('.relationship--single-value__text')!);
    const rects = [...range.getClientRects()];

    return {
      first: rects[0].y + rects[0].height / 2,
      label: box.y + box.height / 2,
      lines: new Set(rects.map(({ y }) => Math.round(y))).size,
    };
  });

  expect(lines).toBeGreaterThan(1);
  expect(Math.abs(label - first)).toBeLessThanOrEqual(1);
  await shoot(page, 'rows-wrapped');
});

test('an app sets the row height on a container with --fb-panel-row-height', async ({ page }) => {
  await expectDescribedRows(
    page,
    'Described tall',
    48,
    '.fb-record-panel { --fb-panel-row-height: 48px; }',
  );
});

test.describe('on a touch screen, one row rhythm', () => {
  test.use({ hasTouch: true, isMobile: true });

  test('an empty person row, with Assign to me, is as tall as every other row', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const id = await todo(page, { title: 'Touch rhythm' });
    await openTodo(page, id, 'Touch rhythm');
    await expect(row(page, 'owner').locator('.fb-panel-person__me')).toBeVisible();
    const rows = await rowInk(page);

    expect(rows.map(({ height, label }) => [label, height])).toEqual(
      rows.map(({ label }) => [label, 44]),
    );
  });
});
