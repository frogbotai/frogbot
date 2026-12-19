import { expect, type Page, test } from '@playwright/test';

const created: Array<{ collection: string; id: number }> = [];

async function create(
  page: Page,
  collection: string,
  title: string,
  data: Record<string, unknown> = {},
) {
  const response = await page.request.post(`/api/${collection}`, { data: { title, ...data } });
  expect(response.ok()).toBe(true);
  const { doc } = (await response.json()) as { doc: { id: number } };
  created.push({ collection, id: doc.id });

  return doc.id;
}

const panel = (page: Page) => page.locator('.fb-record-panel');
const recordParam = (page: Page) => new URL(page.url()).searchParams.get('record');

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
});

test.afterEach(async ({ page }) => {
  for (const { collection, id } of created.splice(0)) {
    await page.request.delete(`/api/${collection}/${id}`);
  }
});

test('panel: false opens rows on the edit page and redirects ?record there', async ({ page }) => {
  const id = await create(page, 'notes', 'No panel note');

  await page.goto(`/collections/notes?record=${id}`);
  await expect(page).toHaveURL(new RegExp(`/collections/notes/${id}$`));

  await page.goto('/collections/notes');
  await page.locator('tbody tr', { hasText: 'No panel note' }).getByRole('link').first().click();
  await expect(page).toHaveURL(new RegExp(`/collections/notes/${id}$`));
  await expect(panel(page)).toHaveCount(0);

  await page.goto('/collections/notes');
  const row = page.locator('tbody tr', { hasText: 'No panel note' });
  await row.locator('td:not(:has(a, input, button))').last().click();
  await expect(page).toHaveURL(new RegExp(`/collections/notes/${id}$`));
  await expect(panel(page)).toHaveCount(0);
});

test('a drafts-autosave collection saves as you type, shows Publish and never asks to leave', async ({
  page,
}) => {
  const id = await create(page, 'journal', 'Autosaved entry');
  const next = await create(page, 'journal', 'Next entry');

  await page.goto(`/collections/journal?record=${id}`);
  const title = page.locator('.fb-record-panel-title__input');
  const marker = page.locator('.fb-record-panel-header__marker');
  await expect(title).toHaveValue('Autosaved entry');
  await expect(page.locator('.fb-record-panel-header__save--save')).toHaveCount(0);
  await expect(page.locator('.fb-record-panel-header__save--publish')).toBeVisible();
  await expect(marker).toHaveText('Saved');

  await title.fill('Autosaved entry changed');
  await expect(marker).toHaveText('Saved');

  await expect
    .poll(async () => {
      const response = await page.request.get(`/api/journal/${id}?draft=true`);

      return ((await response.json()) as { title?: string }).title;
    })
    .toBe('Autosaved entry changed');

  await title.fill('Typed, then j at once');
  await page.locator('tbody tr', { hasText: 'Next entry' }).getByRole('link').first().click();

  await expect.poll(() => recordParam(page)).toBe(String(next));
  await expect(page.locator('#modal-title-fb-record-panel-leave')).toBeHidden();
  await expect
    .poll(async () => {
      const response = await page.request.get(`/api/journal/${id}?draft=true`);

      return ((await response.json()) as { title?: string }).title;
    })
    .toBe('Typed, then j at once');

  await page.goto(`/collections/journal?record=${id}`);
  await expect(title).toHaveValue('Typed, then j at once');
  await page.locator('.fb-record-panel-header__save--publish').click();

  await expect
    .poll(async () => {
      const response = await page.request.get(`/api/journal/${id}`);

      return ((await response.json()) as { _status?: string })._status;
    })
    .toBe('published');
});

test('a drafts collection shows Save draft and Publish, like the edit page', async ({ page }) => {
  const id = await create(page, 'briefs', 'Published brief', { _status: 'published' });
  const published = async () =>
    ((await (await page.request.get(`/api/briefs/${id}`)).json()) as { title?: string }).title;

  const draft = async () =>
    (
      (await (await page.request.get(`/api/briefs/${id}?draft=true`)).json()) as {
        title?: string;
      }
    ).title;

  await page.goto(`/collections/briefs?record=${id}`);
  const header = page.locator('.fb-record-panel-header');
  const title = page.locator('.fb-record-panel-title__input');
  await expect(title).toHaveValue('Published brief');
  await expect(header.locator('.fb-record-panel-header__save--saveDraft')).toBeDisabled();
  await expect(header.locator('.fb-record-panel-header__save--publish')).toBeDisabled();

  await title.fill('Draft brief');
  await expect(header.locator('.fb-record-panel-header__marker')).toHaveText('Unsaved');
  await header.locator('.fb-record-panel-header__save--saveDraft').click();
  await expect.poll(draft).toBe('Draft brief');
  expect(await published()).toBe('Published brief');
  await expect(header.locator('.fb-record-panel-header__tag')).toBeVisible();

  await header.locator('.fb-record-panel-header__save--publish').click();
  await expect.poll(published).toBe('Draft brief');

  await title.fill('Unsaved brief');
  await header.getByRole('button', { exact: true, name: 'Close' }).click();
  await expect(page.locator('#modal-title-fb-record-panel-leave')).toBeVisible();
});

test('Mark complete on a drafts collection saves a draft, never a published version', async ({
  page,
}) => {
  const id = await create(page, 'briefs', 'Brief to finish', { _status: 'published' });

  await page.goto(`/collections/briefs?record=${id}`);
  await expect(page.locator('.fb-record-panel-title__input')).toHaveValue('Brief to finish');

  await page
    .locator('.fb-record-panel-header')
    .getByRole('button', { name: 'Mark complete' })
    .click();

  await expect
    .poll(async () => {
      const response = await page.request.get(`/api/briefs/${id}?draft=true`);

      return ((await response.json()) as { done?: boolean }).done;
    })
    .toBe(true);

  const live = (await (await page.request.get(`/api/briefs/${id}`)).json()) as { done?: boolean };
  expect(live.done ?? false).toBe(false);
});

test('renders the actions, beforeFields and afterFields slots in place', async ({ page }) => {
  const id = await create(page, 'journal', 'Slotted entry');

  await page.goto(`/collections/journal?record=${id}`);
  const header = page.locator('.fb-record-panel-header');
  await expect(header.getByTestId('panel-action')).toHaveCount(0);
  await header.getByRole('button', { name: 'More options' }).click();
  const action = page.getByRole('menu').getByTestId('panel-action');
  await expect(action).toHaveAttribute('data-id', String(id));
  await expect(action).toHaveRole('menuitem');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(panel(page)).toHaveCount(1);

  const before = page.getByTestId('panel-before');
  await expect(before).toHaveText('Before Slotted entry with payload');
  const order = await page
    .locator(
      '.fb-record-panel-title, [data-testid="panel-before"], .fb-record-panel-properties, [data-testid="panel-after"]',
    )
    .evaluateAll((nodes) =>
      nodes.map((node) => node.className || node.getAttribute('data-testid')),
    );

  expect(order).toEqual([
    'fb-record-panel-title',
    'panel-before',
    'fb-record-panel-properties',
    'panel-after',
  ]);
  await expect(page.locator('.fb-record-panel-properties .field-label')).toHaveText([/Mood/]);
  await expect(page.getByTestId('panel-after')).toHaveText('After journal');

  const group = panel(page).locator('.document-fields__fields > #field-weather');
  await expect(group).toBeVisible();
  await expect(panel(page).locator('.document-fields__sidebar-wrap')).toHaveCount(0);
  expect(
    await group.evaluate((node) => {
      const after = document.querySelector('[data-testid="panel-after"]');

      return Boolean(
        after && node.compareDocumentPosition(after) & Node.DOCUMENT_POSITION_FOLLOWING,
      );
    }),
  ).toBe(true);

  await header.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('menuitem', { name: 'Slot close' }).click();
  await expect(panel(page)).toHaveCount(0);
  expect(recordParam(page)).toBeNull();

  await page.goto(`/collections/journal?record=${id}`);
  await expect(page.locator('.fb-record-panel-title__input')).toHaveValue('Slotted entry');
  await panel(page).getByRole('button', { name: 'More options' }).click();
  await page.getByRole('menuitem', { name: 'Slot expand' }).click();
  await expect(page).toHaveURL(new RegExp(`/collections/journal/${id}$`));
});

test('replaces the header, or the whole panel', async ({ page }) => {
  const memo = await create(page, 'memos', 'Header memo');
  const card = await create(page, 'cards', 'Whole card');

  await page.goto(`/collections/memos?record=${memo}`);
  await expect(page.getByTestId('panel-header')).toContainText(`Memo ${memo}`);
  await expect(page.locator('.fb-record-panel-header')).toHaveCount(0);
  await expect(page.locator('.fb-record-panel-title__input')).toHaveValue('Header memo');
  await page.getByRole('button', { name: 'Header close' }).click();
  await expect(panel(page)).toHaveCount(0);

  await page.goto(`/collections/cards?record=${card}`);
  await expect(page.getByTestId('panel-whole')).toContainText(`Card ${card}: Whole card`);
  await expect(page.locator('.fb-record-panel .collection-edit')).toHaveCount(0);
  await page.getByRole('button', { name: 'Whole close' }).click();
  await expect(panel(page)).toHaveCount(0);

  await page.goto(`/collections/cards?record=${card}`);
  await page.getByRole('button', { name: 'Whole expand' }).click();
  await expect(page).toHaveURL(new RegExp(`/collections/cards/${card}$`));
});

test('the bar keeps status, more, expand and close in order; the title shows once', async ({
  page,
}) => {
  const long = `Entry ${'with a very long title that has to wrap '.repeat(3).trim()}`;
  const id = await create(page, 'journal', long);

  await page.goto(`/collections/journal?record=${id}`);
  const header = page.locator('.fb-record-panel-header');
  const title = page.locator('.fb-record-panel-title__input');
  await expect(title).toHaveValue(long);
  await expect(header.locator('.fb-record-panel-title__input')).toHaveCount(0);
  await expect(header.locator('.fb-side-panel-bar__start')).toHaveText('');
  await expect(header.locator('.fb-record-panel-header__complete')).toHaveCount(0);
  expect((await title.boundingBox())!.height).toBeGreaterThan(50);

  const end = await header
    .locator('.fb-side-panel-bar__end > *')
    .evaluateAll((nodes) =>
      nodes.map((node) => node.getAttribute('aria-label') ?? node.textContent),
    );

  expect(end).toEqual(['SavedDraftPublish', 'More options', 'Open full page', 'Close']);
  await expect(header.getByRole('button', { name: 'Open full page' })).toHaveCSS('width', '32px');

  await page.keyboard.press('Escape');
  await expect(panel(page)).toHaveCount(0);
});

test('a shared link adds nothing on the left; the title joins the bar after scrolling', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 520 });
  const id = await create(page, 'tickets', 'Linked ticket', {
    notes: 'line\n'.repeat(60),
    summary: 'Linked',
  });

  await page.goto(`/collections/tickets?record=${id}`);
  const start = page.locator('.fb-record-panel-header .fb-side-panel-bar__start');
  await expect(start).toHaveText('');

  await page.locator('.fb-record-panel__body').evaluate((node) => node.scrollTo(0, 300));
  await expect(start).toHaveText('Linked ticket');

  await page.goto('/collections/tickets');
  await page.locator('tbody tr', { hasText: 'Linked ticket' }).getByRole('link').first().click();
  await expect(page.locator('.fb-record-panel-title__input')).toHaveValue('Linked ticket');
  await expect(start).toHaveText('');
});

test('the menu ends with delete in the danger colour', async ({ page }) => {
  const id = await create(page, 'tickets', 'Menu ticket', { summary: 'Has one' });

  await page.goto(`/collections/tickets?record=${id}`);
  await panel(page).getByRole('button', { name: 'More options' }).click();
  const menu = page.getByRole('menu');
  const items = menu.getByRole('menuitem');
  await expect(items).toHaveText(['Copy link', 'Duplicate', 'Create New', 'Delete']);
  await expect(menu.locator('.fb-side-panel-bar__note')).toHaveText(/^Saved /);
  const deleteColor = await items.last().evaluate((node) => getComputedStyle(node).color);
  const createColor = await items.first().evaluate((node) => getComputedStyle(node).color);
  expect(deleteColor).not.toBe(createColor);
});

test('the footer stays pinned while the body scrolls', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 520 });
  const id = await create(page, 'tickets', 'Footer ticket', {
    notes: 'line\n'.repeat(60),
    summary: 'Pinned',
  });

  await page.goto(`/collections/tickets?record=${id}`);
  const footer = page.getByTestId('panel-footer');
  await expect(footer).toHaveAttribute('data-id', String(id));
  const before = (await footer.boundingBox())!;
  const body = page.locator('.fb-record-panel__body');
  const bodyBox = (await body.boundingBox())!;
  expect(before.y).toBeGreaterThanOrEqual(bodyBox.y + bodyBox.height);

  await body.evaluate((node) => node.scrollTo(0, node.scrollHeight));
  const after = (await footer.boundingBox())!;
  expect(after.y).toBe(before.y);
  await expect(footer.getByRole('textbox', { name: 'Comment' })).toBeVisible();

  await page.goto('/collections/journal');
  await expect(page.locator('.fb-record-panel__footer')).toHaveCount(0);
});

test('pill tabs switch, show activity, and count errors after Save', async ({ page }) => {
  const id = await create(page, 'tickets', 'Tabs ticket', { summary: 'First' });
  await page.request.patch(`/api/tickets/${id}`, { data: { status: 'open' } });

  await page.goto(`/collections/tickets?record=${id}`);
  const tabs = page.locator('.fb-record-panel .fb-pill-tabs');
  await expect(tabs.locator('.tabs-field__tab-button')).toHaveText(['Details', 'Activity']);
  const summary = page.locator('.fb-record-panel #field-summary');
  await expect(summary).toHaveValue('First');

  await tabs.getByRole('tab', { name: 'Activity' }).click();
  const activity = page.locator('.fb-record-panel .fb-activity');

  await expect(activity.locator('.fb-activity__line')).toHaveText([
    /created this/,
    /changed Status to open/,
  ]);

  await tabs.getByRole('tab', { name: 'Details' }).click();
  await summary.fill('');
  await tabs.getByRole('tab', { name: 'Activity' }).click();
  await page.locator('.fb-record-panel-header__save').click();
  const details = tabs.getByRole('tab', { name: /Details/ });
  await expect(details).toHaveClass(/tabs-field__tab-button--has-error/);
  await expect(details.locator('.error-pill')).toHaveText('1');

  await page.goto(`/collections/tickets/${id}`);
  await page.locator('.fb-pill-tabs').getByRole('tab', { name: 'Activity' }).click();
  await expect(page.locator('.fb-activity .fb-activity__line')).toHaveCount(2);
});

test('at 375 px the bar stays one row and the title truncates in it', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 600 });
  const long = 'A reasonably long ticket title that has to truncate in the bar';
  const id = await create(page, 'tickets', long, { notes: 'line\n'.repeat(60), summary: 'x' });

  await page.goto(`/collections/tickets?record=${id}`);
  const header = page.locator('.fb-record-panel-header');
  await expect(page.locator('.fb-record-panel-title__input')).toHaveValue(long);
  await page.locator('.fb-record-panel__body').evaluate((node) => node.scrollTo(0, 400));

  const title = header.locator('.fb-side-panel-bar__title');
  await expect(title).toHaveText(long);
  expect(await title.evaluate((node) => node.scrollWidth > node.clientWidth)).toBe(true);
  expect((await header.boundingBox())!.height).toBeLessThan(64);

  for (const name of ['More options', 'Close']) {
    const box = (await header.getByRole('button', { name }).boundingBox())!;
    expect(box.width).toBe(32);
    expect(box.x + box.width).toBeLessThanOrEqual(375);
  }

  await page.locator('.fb-record-panel #field-summary').fill('edited');
  await expect(header.locator('.fb-record-panel-header__save')).toBeVisible();
  await expect(header.locator('.fb-record-panel-header__marker')).toHaveText('Unsaved');
  expect((await title.boundingBox())!.width).toBeGreaterThan(30);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});

test('Enter in a footer form submits that form, not the record', async ({ page }) => {
  const id = await create(page, 'tickets', 'Footer form', { summary: 'Kept' });
  const saves: string[] = [];

  page.on('request', (request) => {
    if (request.method() !== 'GET' && request.url().includes(`/api/tickets/${id}`)) {
      saves.push(request.method());
    }
  });

  await page.goto(`/collections/tickets?record=${id}`);
  await page.locator('.fb-record-panel #field-notes').fill('Unsaved draft text');
  const footer = page.getByTestId('panel-footer');
  const comment = footer.getByRole('textbox', { name: 'Comment' });
  await comment.fill('A comment');
  await comment.press('Enter');
  await expect(footer).toHaveAttribute('data-sent', 'true');

  const saved = page.waitForResponse(
    (response) =>
      response.request().method() !== 'GET' && response.url().includes(`/api/tickets/${id}`),
  );

  await page.locator('.fb-record-panel-header__save').click();
  await saved;
  expect(saves).toHaveLength(1);
});

test('a footer that renders only text stays visible', async ({ page }) => {
  const id = await create(page, 'journal', 'Text footer');

  await page.goto(`/collections/journal?record=${id}`);
  await expect(page.locator('.fb-record-panel__footer')).toBeVisible();
  await expect(page.locator('.fb-record-panel__footer')).toHaveText(
    'Journal entries save as you type',
  );
});

test('a footer that renders nothing pins nothing', async ({ page }) => {
  const id = await create(page, 'scraps', 'Empty footer');

  await page.goto(`/collections/scraps?record=${id}`);
  await expect(page.locator('.fb-record-panel #field-notes')).toBeVisible();
  await expect(page.locator('.fb-record-panel__footer')).toBeHidden();
});

test('without a text useAsTitle, the top row still shows the title', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 520 });
  const id = await create(page, 'scraps', 'No title field', { notes: 'line\n'.repeat(80) });

  await page.goto(`/collections/scraps?record=${id}`);
  const start = page.locator('.fb-record-panel-header .fb-side-panel-bar__start');
  await expect(start).toContainText(String(id));

  await page.locator('.fb-record-panel__body').evaluate((node) => node.scrollTo(0, 400));
  await expect(start).toContainText(String(id));
});

test('a collection’s PublishButton takes Publish’s place and follows the draft', async ({
  page,
}) => {
  const id = await create(page, 'reviews', 'Quarterly plan');

  await page.goto(`/collections/reviews?record=${id}`);
  const header = page.locator('.fb-record-panel-header');
  const primary = header.locator('.fb-record-panel-header__primary');
  await expect(page.locator('.fb-record-panel-title__input')).toHaveValue('Quarterly plan');
  await expect(primary).toHaveText('Submit for review');
  await expect(header.locator('.fb-record-panel-header__save--publish')).toHaveCount(0);
  await expect(header.locator('.fb-record-panel-header__tag')).toHaveCount(0);
  await expect(header.locator('.fb-record-panel-header__marker')).toHaveText('Saved');

  const end = await header
    .locator('.fb-side-panel-bar__end > *')
    .evaluateAll((nodes) =>
      nodes.map((node) => node.getAttribute('aria-label') ?? node.textContent),
    );

  expect(end).toEqual(['SavedSubmit for review', 'More options', 'Open full page', 'Close']);
  await page.screenshot({ path: test.info().outputPath('primary-1280.png') });

  await primary.getByRole('button', { name: 'Submit for review' }).click();
  await expect(primary).toHaveText('In review');
  await expect
    .poll(async () => {
      const response = await page.request.get(`/api/reviews/${id}?draft=true`);

      return ((await response.json()) as { review?: string }).review;
    })
    .toBe('in-review');
});

test('at 375 px a PublishButton truncates before the menu or close moves', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 600 });
  const id = await create(page, 'reviews', 'Narrow plan');

  await page.goto(`/collections/reviews?record=${id}`);
  const header = page.locator('.fb-record-panel-header');
  const primary = header.locator('.fb-record-panel-header__primary');
  await expect(primary).toHaveText('Submit for review');
  expect((await header.boundingBox())!.height).toBeLessThan(64);

  const slot = (await primary.boundingBox())!;

  for (const name of ['More options', 'Close']) {
    const box = (await header.getByRole('button', { name }).boundingBox())!;
    expect(box.width).toBe(32);
    expect(box.x + box.width).toBeLessThanOrEqual(375);
    expect(box.x >= slot.x + slot.width || box.x + box.width <= slot.x).toBe(true);
  }

  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page.screenshot({ path: test.info().outputPath('primary-375.png') });
});

for (const collection of ['briefs', 'reviews']) {
  test(`at 560 px a long title in the bar never pushes ${collection}' status over the menu`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 240 });
    const long = 'A reasonably long title that has to truncate in the bar';
    const id = await create(page, collection, long);

    await page.goto(`/collections/${collection}?record=${id}`);
    const header = page.locator('.fb-record-panel-header');
    await expect(page.locator('.fb-record-panel-title__input')).toHaveValue(long);
    await page.locator('.fb-record-panel__body').evaluate((node) => node.scrollTo(0, 400));
    await expect(header.locator('.fb-side-panel-bar__title')).toHaveText(long);

    const last = (await header.locator('.fb-side-panel-bar__status > *').last().boundingBox())!;
    const more = (await header.getByRole('button', { name: 'More options' }).boundingBox())!;
    const close = (await header.getByRole('button', { name: 'Close' }).boundingBox())!;

    expect(last.x + last.width).toBeLessThanOrEqual(more.x);
    expect(close.x + close.width).toBeLessThanOrEqual(1440);
  });
}

test('at 375 px, Save draft beside a long PublishButton label never pushes the menu or close out', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 600 });
  const id = await create(page, 'reviews', 'Narrow plan');

  await page.goto(`/collections/reviews?record=${id}`);
  const header = page.locator('.fb-record-panel-header');
  const primary = header.locator('.fb-record-panel-header__primary');
  await expect(primary).toHaveText('Submit for review');

  await primary.evaluate((node) => {
    const label = node.querySelector('.btn__label') ?? node.querySelector('button')!;
    label.textContent = 'Submit this plan for the quarterly leadership review';
    const draft = document.createElement('button');

    draft.className =
      'btn btn--style-secondary btn--size-medium fb-record-panel-header__save fb-record-panel-header__save--saveDraft';

    draft.innerHTML =
      '<span class="btn__content"><span class="btn__label">Save draft</span></span>';

    node.before(draft);
  });

  const bar = (await header.boundingBox())!;
  const slot = (await primary.boundingBox())!;

  for (const name of ['More options', 'Close']) {
    const box = (await header.getByRole('button', { name }).boundingBox())!;
    expect(box.x + box.width, name).toBeLessThanOrEqual(Math.min(375, bar.x + bar.width));
    expect(box.x, name).toBeGreaterThanOrEqual(bar.x);
    expect(box.x >= slot.x + slot.width || box.x + box.width <= slot.x, name).toBe(true);
  }

  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});

for (const [name, markup] of [
  [
    'FormSubmit',
    '<div class="form-submit"><button class="btn btn--style-primary btn--size-medium" type="submit"><span class="btn__content"><span class="btn__label">LABEL</span></span></button></div>',
  ],
  [
    '@frogbotai/ui Button',
    '<button class="fb-button fb-button--default fb-button--size-default" type="button"><span>LABEL</span></button>',
  ],
] as const) {
  test(`a long label in a ${name} truncates inside the PublishButton slot`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 600 });
    const id = await create(page, 'reviews', 'Truncated plan');

    await page.goto(`/collections/reviews?record=${id}`);
    const primary = page.locator('.fb-record-panel-header__primary');
    await expect(primary).toHaveText('Submit for review');

    const fit = await primary.evaluate((node, html) => {
      node.innerHTML = html.replace(
        'LABEL',
        'Submit this plan for the quarterly leadership review and sign-off',
      );

      const slot = node.getBoundingClientRect();
      const button = node.querySelector('button')!.getBoundingClientRect();
      const label = [...node.querySelectorAll('button span')].at(-1)!;

      return {
        buttonInside: button.right <= slot.right + 0.5,
        ellipsis: getComputedStyle(label).textOverflow,
        truncated: label.scrollWidth > label.clientWidth,
      };
    }, markup);

    expect(fit).toEqual({ buttonInside: true, ellipsis: 'ellipsis', truncated: true });
  });
}
