import { expect, type Locator, type Page, test } from '@playwright/test';

import { pressPayloadHotkey } from './__helpers/hotkey';

const viewport = { width: 1440, height: 900 };

let id: number | string | undefined;
let slug = '';
let memoId: number | string | undefined;
let noteId: number | string | undefined;

const panel = (page: Page) => page.locator('.fb-record-panel').first();
const button = (scope: Locator) => scope.locator('#action-panel-live-preview');
const iframe = (scope: Locator) => scope.locator('#live-preview-iframe');
const titleInput = (scope: Locator) =>
  scope.locator('.fb-record-panel__layer .fb-record-panel-title__input');

const pageTitle = (page: Page) =>
  page.frameLocator('.fb-record-panel #live-preview-iframe').locator('#page-title');

async function setPreviewPreference(page: Page, editViewType: 'default' | 'live-preview') {
  const response = await page.request.post('/api/payload-preferences/collection-pages', {
    data: { value: { editViewType } },
  });

  expect(response.ok()).toBe(true);
}

async function openInPanel(page: Page) {
  await page.goto(`/collections/pages?record=${id}`);
  await expect(titleInput(panel(page))).toHaveValue('Home');
}

test.describe('live preview in the record panel', () => {
  test.use({ viewport });

  test.beforeEach(async ({ page }) => {
    slug = `panel-${Date.now()}`;

    const response = await page.request.post('/api/pages?draft=true', {
      data: { title: 'Home', slug, _status: 'draft' },
    });

    expect(response.ok()).toBe(true);

    const created = await response.json();
    id = created.doc?.id ?? created.id;

    await setPreviewPreference(page, 'default');
  });

  test.afterEach(async ({ page }) => {
    await setPreviewPreference(page, 'default');

    if (memoId !== undefined) {
      expect((await page.request.delete(`/api/memos/${memoId}`)).ok()).toBe(true);
      await page.request.delete('/api/payload-preferences/collection-memos');
      memoId = undefined;
    }

    if (noteId !== undefined) {
      expect((await page.request.delete(`/api/notes/${noteId}`)).ok()).toBe(true);
      await page.request.delete('/api/payload-preferences/collection-notes');
      noteId = undefined;
    }

    if (id !== undefined) {
      const response = await page.request.delete(`/api/pages/${id}`);

      expect(response.ok()).toBe(true);
    }

    id = undefined;
  });

  test('the bar shows the preview button for a collection with live preview, not for one without', async ({
    page,
  }) => {
    await openInPanel(page);

    await expect(button(panel(page))).toBeVisible();
    await expect(button(panel(page))).toHaveAttribute('aria-pressed', 'false');

    const me = await page.request.get('/api/users/me');
    const { user } = (await me.json()) as { user: { id: number | string } };

    await page.goto(`/collections/users?record=${user.id}`);
    await expect(panel(page).locator('.fb-record-panel-header')).toBeVisible();
    await expect(button(panel(page))).toHaveCount(0);
  });

  test('the preview replaces the form, shows typed edits, and keeps them when switched back', async ({
    page,
  }) => {
    await openInPanel(page);

    const scope = panel(page);

    await button(scope).click();
    await expect(button(scope)).toHaveAttribute('aria-pressed', 'true');
    await expect(iframe(scope)).toBeVisible();
    await expect
      .poll(() => iframe(scope).getAttribute('src'))
      .toMatch(new RegExp(`/pages/${slug}$`));
    await expect(scope.locator('.collection-edit__main')).toBeHidden();
    await expect(pageTitle(page)).toHaveText('Home', { timeout: 30_000 });
    await page.mouse.move(0, 0);

    const middle = async (locator: Locator) => {
      const box = (await locator.boundingBox())!;

      return box.y + box.height / 2;
    };

    await expect
      .poll(() => middle(button(scope)))
      .toBeCloseTo(await middle(scope.getByRole('button', { name: 'More options' })), 0);

    const frame = await iframe(scope).boundingBox();
    const body = await scope.boundingBox();

    expect(frame!.width).toBeGreaterThan(body!.width - 4);
    expect(frame!.height).toBeGreaterThan(body!.height / 2);

    await button(scope).click();
    await expect(scope.locator('.collection-edit__main')).toBeVisible();
    await titleInput(scope).fill('Home (Edited)');

    await button(scope).click();
    await expect(pageTitle(page)).toHaveText('Home (Edited)', { timeout: 15_000 });

    await button(scope).click();
    await expect(titleInput(scope)).toHaveValue('Home (Edited)');
  });

  test('the choice is remembered when the panel opens again', async ({ page }) => {
    await openInPanel(page);
    await button(panel(page)).click();
    await expect(iframe(panel(page))).toBeVisible();

    await expect
      .poll(async () => {
        const response = await page.request.get('/api/payload-preferences/collection-pages');

        return ((await response.json()) as { value?: { editViewType?: string } }).value
          ?.editViewType;
      })
      .toBe('live-preview');

    await page.goto('/collections/pages');
    await page.goto(`/collections/pages?record=${id}`);
    await expect(button(panel(page))).toHaveAttribute('aria-pressed', 'true');
    await expect(iframe(panel(page))).toBeVisible();
  });

  test('a custom panel Header gets no button and no preview, even with the preview chosen', async ({
    page,
  }) => {
    const response = await page.request.post('/api/memos', {
      data: { title: 'Memo', slug },
    });

    expect(response.ok()).toBe(true);

    memoId = ((await response.json()) as { doc: { id: number | string } }).doc.id;

    const preference = await page.request.post('/api/payload-preferences/collection-memos', {
      data: { value: { editViewType: 'live-preview' } },
    });

    expect(preference.ok()).toBe(true);

    await page.goto(`/collections/memos?record=${memoId}`);
    await expect(panel(page).getByTestId('panel-header')).toBeVisible();
    await expect(button(panel(page))).toHaveCount(0);
    await expect(panel(page).locator('.collection-edit__main')).toBeVisible();
    await expect(iframe(panel(page))).toBeHidden();
  });

  test('a new record of a string-url collection opens on its form, with the preview chosen', async ({
    page,
  }) => {
    const created = await page.request.post('/api/notes', { data: { title: 'Note' } });

    expect(created.ok()).toBe(true);

    noteId = ((await created.json()) as { doc: { id: number | string } }).doc.id;

    const preference = await page.request.post('/api/payload-preferences/collection-notes', {
      data: { value: { editViewType: 'live-preview' } },
    });

    expect(preference.ok()).toBe(true);

    const scope = panel(page);

    await page.goto(`/collections/notes?record=${noteId}`);
    await expect(titleInput(scope)).toHaveValue('Note');
    await expect(iframe(scope)).toBeVisible();

    await scope.getByRole('button', { name: 'More options' }).click();
    await page.getByRole('menuitem', { name: 'Create New' }).click();
    await expect(button(scope)).toHaveCount(0);
    await expect(scope.locator('.collection-edit__main')).toBeVisible();
  });

  test('on a phone the preview is in the ••• menu, so the bar keeps its menu in view', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await openInPanel(page);

    const scope = panel(page);
    const more = scope.getByRole('button', { name: 'More options' });

    await expect(scope.locator('button#action-panel-live-preview')).toHaveCount(0);
    expect((await more.boundingBox())!.x + 32).toBeLessThanOrEqual(375);

    await more.click();
    await page.getByRole('menuitem', { name: 'Live Preview' }).click();
    await expect(iframe(scope)).toBeVisible();
    await expect(pageTitle(page)).toHaveText('Home', { timeout: 30_000 });

    await more.click();
    await page.getByRole('menuitem', { name: 'Show fields' }).click();
    await expect(scope.locator('.collection-edit__main')).toBeVisible();
  });

  test('a save from elsewhere updates the open form and preview, and keeps unsaved typing', async ({
    page,
  }) => {
    await openInPanel(page);

    const scope = panel(page);
    const slugInput = scope.locator('#field-slug');

    await slugInput.fill(`${slug}-typed`);

    const theirs = await page.request.patch(`/api/pages/${id}?draft=true`, {
      data: { title: 'Saved elsewhere' },
    });

    expect(theirs.ok()).toBe(true);
    await expect(titleInput(scope)).toHaveValue('Saved elsewhere', { timeout: 15_000 });
    await expect(slugInput).toHaveValue(`${slug}-typed`);

    await slugInput.fill(slug);
    await button(scope).click();
    await expect(pageTitle(page)).toHaveText('Saved elsewhere', { timeout: 30_000 });

    const again = await page.request.patch(`/api/pages/${id}?draft=true`, {
      data: { title: 'Saved again' },
    });

    expect(again.ok()).toBe(true);
    await expect(pageTitle(page)).toHaveText('Saved again', { timeout: 15_000 });
    await button(scope).click();
    await expect(titleInput(scope)).toHaveValue('Saved again');
  });

  test('typing in the field a save from elsewhere changes keeps the typing, and your save wins', async ({
    page,
  }) => {
    await openInPanel(page);

    const scope = panel(page);

    await titleInput(scope).fill('Mine');

    const theirs = await page.request.patch(`/api/pages/${id}?draft=true`, {
      data: { title: 'Theirs', slug: `${slug}-theirs` },
    });

    expect(theirs.ok()).toBe(true);
    await expect(scope.locator('#field-slug')).toHaveValue(`${slug}-theirs`, { timeout: 15_000 });
    await expect(titleInput(scope)).toHaveValue('Mine');

    await pressPayloadHotkey(page, 's');

    await expect
      .poll(
        async () =>
          (
            (await (await page.request.get(`/api/pages/${id}?draft=true`)).json()) as {
              title: string;
            }
          ).title,
        { timeout: 15_000 },
      )
      .toBe('Mine');

    const later = await page.request.patch(`/api/pages/${id}?draft=true`, {
      data: { title: 'Later' },
    });

    expect(later.ok()).toBe(true);
    await expect(titleInput(scope)).toHaveValue('Later', { timeout: 15_000 });
  });

  test('a save from elsewhere that changes the slug moves the preview to the new URL', async ({
    page,
  }) => {
    await openInPanel(page);

    const scope = panel(page);

    await button(scope).click();
    await expect(iframe(scope)).toHaveAttribute('src', new RegExp(`/pages/${slug}$`));

    const theirs = await page.request.patch(`/api/pages/${id}?draft=true`, {
      data: { slug: `${slug}-moved` },
    });

    expect(theirs.ok()).toBe(true);
    await expect(iframe(scope)).toHaveAttribute('src', new RegExp(`/pages/${slug}-moved$`), {
      timeout: 15_000,
    });
  });

  test('a publish from elsewhere clears the Draft tag and the Publish button', async ({ page }) => {
    await openInPanel(page);

    const scope = panel(page);

    await expect(scope.locator('.fb-record-panel-header__tag')).toBeVisible();

    const theirs = await page.request.patch(`/api/pages/${id}`, {
      data: { _status: 'published', title: 'Published elsewhere' },
    });

    expect(theirs.ok()).toBe(true);
    await expect(titleInput(scope)).toHaveValue('Published elsewhere', { timeout: 15_000 });
    await expect(scope.locator('.fb-record-panel-header__tag')).toHaveCount(0);
    await expect(scope.locator('.fb-record-panel-header__save--publish')).toBeDisabled();
  });

  test("the panel's own save doesn't make it read the record back", async ({ page }) => {
    await openInPanel(page);

    const scope = panel(page);
    const loads: string[] = [];

    page.on('request', (request) => {
      if (decodeURIComponent(request.url()).includes('where[id][equals]')) {
        loads.push(request.url());
      }
    });

    await titleInput(scope).fill('Mine');

    const own = page.waitForResponse(
      (response) =>
        response.request().method() === 'PATCH' &&
        new URL(response.url()).pathname.endsWith(`/api/pages/${id}`),
    );

    await scope.locator('.fb-record-panel-header__save--saveDraft').click();
    await own;

    await expect
      .poll(
        async () =>
          (
            (await (await page.request.get(`/api/pages/${id}?draft=true`)).json()) as {
              title: string;
            }
          ).title,
      )
      .toBe('Mine');

    const later = await page.request.patch(`/api/pages/${id}?draft=true`, {
      data: { title: 'Later' },
    });

    expect(later.ok()).toBe(true);
    await expect(titleInput(scope)).toHaveValue('Later', { timeout: 15_000 });
    expect(loads).toHaveLength(1);
  });

  test('the chat side panel takes a save from elsewhere', async ({ page }) => {
    await page.goto(`/collections/chats/create?panel=record:pages/${id}`);

    const scope = page.locator('.fb-record-panel--embedded');

    await expect(titleInput(scope)).toHaveValue('Home');

    const theirs = await page.request.patch(`/api/pages/${id}?draft=true`, {
      data: { title: 'Agent wrote this' },
    });

    expect(theirs.ok()).toBe(true);
    await expect(titleInput(scope)).toHaveValue('Agent wrote this', { timeout: 15_000 });
  });

  test('the chat side panel shows the same button and preview', async ({ page }) => {
    await page.goto(`/collections/chats/create?panel=record:pages/${id}`);

    const scope = page.locator('.fb-record-panel--embedded');

    await expect(titleInput(scope)).toHaveValue('Home');
    await button(scope).click();
    await expect(iframe(scope)).toBeVisible();
    await expect(scope.locator('.collection-edit__main')).toBeHidden();
    await expect(pageTitle(page)).toHaveText('Home', { timeout: 30_000 });
  });
});

test.describe('a PublishButton in the record panel with Live Preview', () => {
  test.use({ viewport });

  let reviewId: number | string | undefined;

  const primary = (scope: Locator) => scope.locator('.fb-record-panel-header__primary');

  async function expectUnclipped(scope: Locator) {
    const header = scope.locator('.fb-record-panel-header');
    const last = (await header.locator('.fb-side-panel-bar__status > *').last().boundingBox())!;
    const more = (await header.getByRole('button', { name: 'More options' }).boundingBox())!;
    const close = (await header.getByRole('button', { name: 'Close' }).boundingBox())!;

    expect(last.x + last.width).toBeLessThanOrEqual(more.x);
    expect(close.x + close.width).toBeLessThanOrEqual(viewport.width);
  }

  test.beforeEach(async ({ page }) => {
    const response = await page.request.post('/api/reviews?draft=true', {
      data: { title: 'Launch plan', review: 'in-review', _status: 'draft' },
    });

    expect(response.ok()).toBe(true);
    reviewId = ((await response.json()) as { doc: { id: number } }).doc.id;
  });

  test.afterEach(async ({ page }) => {
    if (reviewId !== undefined) {
      expect((await page.request.delete(`/api/reviews/${reviewId}`)).ok()).toBe(true);
      await page.request.delete('/api/payload-preferences/collection-reviews');
      reviewId = undefined;
    }
  });

  test('stays beside the preview button with the preview on, and follows a status change from elsewhere', async ({
    page,
  }) => {
    await page.goto(`/collections/reviews?record=${reviewId}`);

    const scope = panel(page);

    await expect(titleInput(scope)).toHaveValue('Launch plan');
    await expect(primary(scope)).toHaveText('In review');
    await expect(scope.locator('.fb-record-panel-header__save--publish')).toHaveCount(0);

    await button(scope).click();
    await expect(iframe(scope)).toBeVisible();
    await expect(primary(scope)).toHaveText('In review');
    await expectUnclipped(scope);

    const theirs = await page.request.patch(`/api/reviews/${reviewId}?draft=true`, {
      data: { review: 'approved' },
    });

    expect(theirs.ok()).toBe(true);
    await expect(primary(scope).getByRole('button', { name: 'Publish' })).toBeVisible({
      timeout: 15_000,
    });

    await page.screenshot({ path: test.info().outputPath('primary-preview.png') });
    await primary(scope).getByRole('button', { name: 'Publish' }).click();

    await expect
      .poll(async () => {
        const response = await page.request.get(`/api/reviews/${reviewId}`);

        return ((await response.json()) as { _status?: string })._status;
      })
      .toBe('published');
  });

  test('shows in the chat side panel too', async ({ page }) => {
    await page.goto(`/collections/chats/create?panel=record:reviews/${reviewId}`);

    const scope = page.locator('.fb-record-panel--embedded');

    await expect(titleInput(scope)).toHaveValue('Launch plan');
    await expect(primary(scope)).toHaveText('In review');
    await button(scope).click();
    await expect(iframe(scope)).toBeVisible();
    await expect(primary(scope)).toHaveText('In review');
    await expectUnclipped(scope);
    await page.screenshot({ path: test.info().outputPath('primary-chat.png') });
  });
});
