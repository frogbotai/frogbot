import { expect, type Locator, type Page, test } from '@playwright/test';

import {
  cellAccessSlug,
  cellDraftsSlug,
  cellKindsSlug,
  tagsSlug,
} from './fixtures/question/shared';

type Doc = Record<string, unknown> & { id: number | string };

const stamp = () => `${Date.now()}-${Math.round(Math.random() * 1e6)}`;

async function create(page: Page, collection: string, data: Record<string, unknown>) {
  const response = await page.request.post(`/api/${collection}`, { data });

  expect(response.ok()).toBe(true);

  return (await response.json()).doc as Doc;
}

async function stored(page: Page, collection: string, id: number | string, draft = false) {
  const response = await page.request.get(
    `/api/${collection}/${id}?depth=0${draft ? '&draft=true' : ''}`,
  );

  return (await response.json()) as Doc;
}

function cell(page: Page, title: string, column: string) {
  return page.locator('tbody tr', { hasText: title }).locator(`td.cell-${column}`);
}

function editor(target: Locator) {
  return target.locator('.fb-cell-editor');
}

async function open(page: Page, collection: string, search: string) {
  await page.goto(`/collections/${collection}?search=${encodeURIComponent(search)}`);
}

async function typeAndSave(page: Page, target: Locator, text: string) {
  await target.click();
  await expect(editor(target).locator('input').first()).toBeFocused();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
  await expect(editor(target)).toHaveCount(0);
}

test('every kind with an input edits in its cell', async ({ page }) => {
  const title = `Kinds ${stamp()}`;
  const doc = await create(page, cellKindsSlug, { title });

  await open(page, cellKindsSlug, title);

  const typed: Array<[string, string, (value: unknown) => boolean]> = [
    ['budget', '12.5', (value) => value === 12.5],
    ['progress', '42.5', (value) => value === 0.425],
    ['timeSpent', '1:30', (value) => value === 5400],
    ['website', 'example.com/pricing', (value) => String(value).includes('example.com/pricing')],
    ['phone', '5551234567', (value) => String(value).replace(/\D/g, '').endsWith('5551234567')],
    ['sku', '0123456789012', (value) => value === '0123456789012'],
    ['color', '#3B82F6', (value) => value === '#3B82F6'],
    ['blurb', 'Written by hand', (value) => value === 'Written by hand'],
  ];

  for (const [column, text, check] of typed) {
    await typeAndSave(page, cell(page, title, column), text);

    await expect
      .poll(async () => check((await stored(page, cellKindsSlug, doc.id))[column]), {
        message: column,
      })
      .toBe(true);
  }

  const score = cell(page, title, 'score');

  await score.click();
  await editor(score).locator('label', { hasText: '4 stars' }).click();
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await stored(page, cellKindsSlug, doc.id)).score).toBe(4);
  await expect(editor(score)).toHaveCount(0);
});

test('an invalid value shows the field error and sends nothing', async ({ page }) => {
  const title = `Invalid ${stamp()}`;

  await create(page, cellKindsSlug, { title, progress: 0.1 });
  await open(page, cellKindsSlug, title);

  const sent: string[] = [];

  page.on('request', (request) => {
    if (request.method() === 'PATCH') sent.push(request.url());
  });

  const progress = cell(page, title, 'progress');

  await progress.click();
  await expect(editor(progress).locator('input')).toBeFocused();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('abc');
  await page.keyboard.press('Enter');

  await expect(editor(progress).locator('.field-type.error')).toHaveCount(1);
  await expect(editor(progress).locator('input')).toHaveValue('abc');
  expect(sent).toEqual([]);

  await page.keyboard.press('Escape');
  await expect(editor(progress)).toHaveCount(0);
  await expect(progress).toContainText('10');
});

test('read-only, denied, generated and hasMany cells stay plain', async ({ page }) => {
  const title = `Plain ${stamp()}`;
  const tag = await create(page, tagsSlug, { name: `Tag ${stamp()}` });

  await create(page, cellKindsSlug, { title, tags: [tag.id] });
  await open(page, cellKindsSlug, title);

  await expect(cell(page, title, 'budget')).toHaveAttribute('data-cell-edit', 'budget');

  await expect(cell(page, title, 'title')).toHaveAttribute('data-cell-edit-click', 'false');

  for (const column of ['number', 'locked', 'secret', 'tags']) {
    await expect(cell(page, title, column)).not.toHaveAttribute('data-cell-edit');
  }

  await cell(page, title, 'tags').click();
  await expect(page.locator('.fb-record-panel')).toBeVisible();
  await expect(page.locator('.fb-cell-editor')).toHaveCount(0);
});

test('a drafts collection saves a cell as a draft and never publishes', async ({ page }) => {
  const title = `Draft ${stamp()}`;
  const doc = await create(page, cellDraftsSlug, {
    title,
    note: 'published',
    _status: 'published',
  });

  await open(page, cellDraftsSlug, title);

  const saved = page.waitForRequest(
    (request) =>
      request.method() === 'PATCH' && new URL(request.url()).pathname.endsWith(`/${doc.id}`),
  );

  await typeAndSave(page, cell(page, title, 'note'), 'drafted');

  const request = await saved;

  expect(new URL(request.url()).searchParams.get('draft')).toBe('true');
  await expect
    .poll(async () => (await stored(page, cellDraftsSlug, doc.id, true)).note)
    .toBe('drafted');

  const draft = await stored(page, cellDraftsSlug, doc.id, true);
  const published = await stored(page, cellDraftsSlug, doc.id);

  expect(draft._status).toBe('draft');
  expect(published.note).toBe('published');
  await expect(cell(page, title, 'note')).toContainText('drafted');
});

test('a field whose condition reads another field edits in its cell', async ({ page }) => {
  const title = `Condition ${stamp()}`;
  const doc = await create(page, cellDraftsSlug, { title, extra: 'before' });

  await open(page, cellDraftsSlug, title);

  const patch = page.waitForRequest((request) => request.method() === 'PATCH');

  await typeAndSave(page, cell(page, title, 'extra'), 'after');

  const payload = /name="_payload"\r\n\r\n(.*)\r\n/.exec((await patch).postData() ?? '')?.[1];

  expect(JSON.parse(payload ?? 'null')).toEqual({ extra: 'after', _status: 'draft' });
  await expect
    .poll(async () => (await stored(page, cellDraftsSlug, doc.id, true)).extra)
    .toBe('after');
});

test('a group field whose condition reads a sibling stays open while typing and saves', async ({
  page,
}) => {
  const title = `Cond ${stamp()}`;
  const doc = await create(page, cellAccessSlug, {
    title,
    address: { country: 'US', city: 'Austin' },
  });

  await open(page, cellAccessSlug, title);

  const city = cell(page, title, 'address__city');

  await expect(city).toHaveAttribute('data-cell-edit', 'address.city');
  await city.click();
  await expect(editor(city).locator('input')).toBeFocused();
  await page.keyboard.press('ControlOrMeta+a');

  const changed = page.waitForResponse((response) => response.request().method() === 'POST');

  await page.keyboard.type('Dallas');
  await changed;
  await expect(editor(city).locator('input')).toHaveValue('Dallas');
  await page.keyboard.press('Enter');
  await expect(editor(city)).toHaveCount(0);

  await expect
    .poll(async () => (await stored(page, cellAccessSlug, doc.id)).address)
    .toMatchObject({ city: 'Dallas', country: 'US' });
});

test('a row the person may not update stays plain', async ({ page }) => {
  const title = `Closed ${stamp()}`;

  await create(page, cellAccessSlug, { title, open: false, note: 'before' });
  await create(page, cellAccessSlug, { title: `${title} open`, note: 'before' });
  await open(page, cellAccessSlug, title);

  await expect(cell(page, `${title} open`, 'note')).toHaveAttribute('data-cell-edit', 'note');
  await expect(page.locator('tbody tr', { hasText: title }).first()).toBeVisible();

  const closed = page.locator('tbody tr', { hasText: title }).filter({ hasNotText: 'open' });

  await expect(closed.locator('td.cell-note')).not.toHaveAttribute('data-cell-edit');
});

test('a field whose update access denies this record stays plain', async ({ page }) => {
  const title = `Archived ${stamp()}`;

  await create(page, cellAccessSlug, { title, archived: true, note: 'before' });
  await create(page, cellAccessSlug, { title: `${title} live`, note: 'before' });
  await open(page, cellAccessSlug, title);

  await expect(cell(page, `${title} live`, 'note')).toHaveAttribute('data-cell-edit', 'note');

  const archived = page.locator('tbody tr', { hasText: title }).filter({ hasNotText: 'live' });

  await expect(archived.locator('td.cell-note')).not.toHaveAttribute('data-cell-edit');
});

test('inlineAdd: false hides the add rows, which another list keeps', async ({ page }) => {
  const title = `No add ${stamp()}`;

  await create(page, cellKindsSlug, { title });
  await open(page, cellKindsSlug, title);
  await expect(cell(page, title, 'budget')).toBeVisible();
  await expect(page.locator('.fb-list-add')).toHaveCount(0);

  await create(page, cellDraftsSlug, { title });
  await open(page, cellDraftsSlug, title);
  await expect(page.getByRole('button', { name: /^Add / })).toBeVisible();
});

test("a new row takes the value the view's config filter fixes", async ({ page }) => {
  const title = `Starred ${stamp()}`;

  await page.goto(`/collections/${cellDraftsSlug}`);
  await page.getByRole('button', { name: /^Add / }).click();
  await page.keyboard.type(title);
  await page.keyboard.press('Enter');

  await expect
    .poll(async () => {
      const response = await page.request.get(
        `/api/${cellDraftsSlug}?draft=true&where[title][equals]=${encodeURIComponent(title)}`,
      );

      const { docs } = (await response.json()) as { docs: { note?: string }[] };

      return docs[0]?.note;
    })
    .toBe('starred');
});

test('the status column tells a new draft from a changed published record and fits', async ({
  page,
}) => {
  const title = `Status ${stamp()}`;
  const live = await create(page, cellDraftsSlug, { title: `${title} live`, _status: 'published' });
  const edited = await page.request.patch(`/api/${cellDraftsSlug}/${live.id}?draft=true`, {
    data: { note: 'unpublished edit', _status: 'draft' },
  });

  expect(edited.ok()).toBe(true);
  await create(page, cellDraftsSlug, { title: `${title} new`, _status: 'draft' });

  await page.setViewportSize({ width: 1520, height: 860 });

  await page.goto(
    `/collections/${cellDraftsSlug}?search=${encodeURIComponent(title)}&columns=${encodeURIComponent(
      JSON.stringify(['title', '_status', 'updatedAt']),
    )}`,
  );

  const changed = cell(page, `${title} live`, '_status');
  const badge = changed.locator('.fb-status-cell');

  const draft = cell(page, `${title} new`, '_status');

  await expect(draft).toHaveText('Draft');
  await expect(badge).toHaveText(/^Changed/);
  await expect(badge).not.toHaveAttribute('title');

  const [cellBox, badgeBox] = await Promise.all([changed.boundingBox(), badge.boundingBox()]);

  expect(badgeBox!.x + badgeBox!.width).toBeLessThanOrEqual(cellBox!.x + cellBox!.width);

  for (const target of [changed, draft]) {
    const clipped = await target
      .locator('.fb-status-cell')
      .evaluate((pill) =>
        [pill, pill.querySelector<HTMLElement>('.fb-status-cell__label')!].some(
          (part) => part.scrollWidth > part.clientWidth,
        ),
      );

    expect(clipped).toBe(false);
  }

  await badge.hover();
  await expect(page.getByRole('tooltip')).toContainText('Draft (has published version)');
});

const statusPreference = `/api/payload-preferences/collection-${cellDraftsSlug}-view-list`;

test.describe('a narrowed status column', () => {
  test.afterEach(async ({ page }) => {
    await page.request.delete(statusPreference);
  });

  test('ends the badge in an ellipsis and shows the whole label on hover', async ({ page }) => {
    const title = `Narrow ${stamp()}`;
    const live = await create(page, cellDraftsSlug, {
      title: `${title} changed`,
      _status: 'published',
    });

    const edited = await page.request.patch(`/api/${cellDraftsSlug}/${live.id}?draft=true`, {
      data: { note: 'unpublished edit', _status: 'draft' },
    });

    expect(edited.ok()).toBe(true);
    await create(page, cellDraftsSlug, { title: `${title} published`, _status: 'published' });

    await page.request.post(statusPreference, { data: { value: { widths: { _status: 60 } } } });

    await page.setViewportSize({ width: 1520, height: 860 });

    await page.goto(
      `/collections/${cellDraftsSlug}?search=${encodeURIComponent(title)}&columns=${encodeURIComponent(
        JSON.stringify(['title', '_status', 'updatedAt']),
      )}`,
    );

    const target = cell(page, `${title} changed`, '_status');
    const badge = target.locator('.fb-status-cell');
    const published = cell(page, `${title} published`, '_status').locator('.fb-status-cell');

    await expect(badge).toBeVisible();

    const shown = await target.evaluate((element) => {
      const box = element.getBoundingClientRect();
      const pill = element.querySelector<HTMLElement>('.fb-status-cell')!;
      const label = element.querySelector<HTMLElement>('.fb-status-cell__label')!;
      const clipping = [pill, label].find((part) => part.scrollWidth > part.clientWidth);

      return {
        clipped: Boolean(clipping),
        ellipsis: clipping ? getComputedStyle(clipping).textOverflow : 'none',
        inside: pill.getBoundingClientRect().right <= box.right + 0.5,
        width: Math.round(box.width),
      };
    });

    expect(shown).toEqual({ clipped: true, ellipsis: 'ellipsis', inside: true, width: 60 });

    await badge.hover();
    await expect(page.getByRole('tooltip')).toContainText('Draft (has published version)');

    await page.mouse.move(0, 0);
    await expect(page.getByRole('tooltip')).toHaveCount(0);
    await published.hover();
    await expect(page.getByRole('tooltip')).toHaveText('Published');
  });
});
