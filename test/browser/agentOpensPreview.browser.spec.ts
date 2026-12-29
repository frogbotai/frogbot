import { expect, type Page, test } from '@playwright/test';

import { startStubChatModel, type StubChatModel } from '../__helpers/shared/StubChatModel';
import { composerInput, fillComposer } from './__helpers/composer';
import { modelPort } from './fixtures/live-preview/src/shared';

const viewport = { width: 1440, height: 900 };

let chat: StubChatModel;
let slug = '';

const recordPanel = (page: Page) => page.locator('.fb-record-panel--embedded');
const iframe = (page: Page) => recordPanel(page).locator('#live-preview-iframe');
const sourceChip = (page: Page, title: string) =>
  page.locator('[data-part="source-document"]', { hasText: title });

const pageTitle = (page: Page) =>
  page.frameLocator('.fb-record-panel #live-preview-iframe').locator('#page-title');

test.setTimeout(90_000);
test.use({ viewport });

async function editViewType(page: Page): Promise<unknown> {
  const response = await page.request.get('/api/payload-preferences/collection-pages');

  if (!response.ok()) return undefined;

  return ((await response.json()) as { value?: { editViewType?: unknown } }).value?.editViewType;
}

async function setEditViewType(page: Page, value: 'default' | 'live-preview') {
  const response = await page.request.post('/api/payload-preferences/collection-pages', {
    data: { value: { editViewType: value } },
  });

  expect(response.ok()).toBe(true);
}

async function send(page: Page, text: string) {
  await fillComposer(page, text);
  await composerInput(page).press('Enter');
}

function createsPage(title: string) {
  chat.respond(
    {
      toolCalls: [
        {
          id: `call-${slug}`,
          name: 'create_record',
          input: { collection: 'pages', data: { title, slug } },
        },
      ],
    },
    { text: 'I drafted the page.' },
  );
}

async function savePage(page: Page, title: string, pageSlug = slug) {
  const response = await page.request.post('/api/pages?draft=true', {
    data: { title, slug: pageSlug },
  });

  expect(response.ok()).toBe(true);

  return ((await response.json()) as { doc: { id: number | string } }).doc.id;
}

function respondOpening(id: number | string, callId: string, text: string) {
  chat.respond(
    { toolCalls: [{ id: callId, name: 'open_record', input: { collection: 'pages', id } }] },
    { text },
  );
}

async function opensPage(page: Page, title: string) {
  respondOpening(await savePage(page, title), `call-${slug}`, 'I drafted the page.');
}

function answerTo(callId: string): unknown {
  const message = chat.requests
    .flatMap(({ messages }) => messages)
    .find(({ role, tool_call_id }) => role === 'tool' && tool_call_id === callId);

  return typeof message?.content === 'string' ? JSON.parse(message.content) : message?.content;
}

test.beforeAll(async () => {
  chat = await startStubChatModel(modelPort);
});

test.beforeEach(async ({ page }) => {
  chat.reset();
  slug = `agent-${Date.now()}`;
  await setEditViewType(page, 'default');
  await page.goto('/collections/chats/create');
  await expect(composerInput(page)).toBeVisible();
});

test.afterEach(async ({ page }) => {
  await setEditViewType(page, 'default');
  await page.request.delete(`/api/pages?where[slug][like]=${slug}`);
});

test.afterAll(async () => {
  await chat.close();
});

test.describe('the agent opens a saved record beside the chat', () => {
  test('a page it opens shows in Live Preview, and the saved view stays the same', async ({
    page,
  }) => {
    await opensPage(page, 'Launch post');
    await send(page, 'Draft the launch post');

    await expect(page.getByText('I drafted the page.')).toBeVisible();
    await expect(iframe(page)).toBeVisible();
    await expect(pageTitle(page)).toHaveText('Launch post', { timeout: 30_000 });
    await expect(recordPanel(page).locator('.collection-edit__main')).toBeHidden();

    const frame = await iframe(page).boundingBox();
    const body = await recordPanel(page).boundingBox();

    expect(frame!.width).toBeGreaterThan(body!.width - 4);
    expect(await editViewType(page)).toBe('default');
    expect(new URL(page.url()).searchParams.get('panel')).toMatch(/^record:pages\//);

    await recordPanel(page).locator('#action-panel-live-preview').click();
    await expect(recordPanel(page).locator('.collection-edit__main')).toBeVisible();
    await expect.poll(() => editViewType(page)).toBe('default');

    await page.reload();
    await expect(recordPanel(page).locator('.collection-edit__main')).toBeVisible();
    await expect(iframe(page)).toHaveCount(0);
  });

  test('a record of a collection without Live Preview opens in its form', async ({ page }) => {
    const me = await page.request.get('/api/users/me');
    const { user } = (await me.json()) as { user: { id: number | string } };

    chat.respond(
      {
        toolCalls: [
          {
            id: `call-${slug}`,
            name: 'open_record',
            input: { collection: 'users', id: user.id },
          },
        ],
      },
      { text: 'Your account is open.' },
    );

    await send(page, 'Open my account');
    await expect(page.getByText('Your account is open.')).toBeVisible();
    await expect(recordPanel(page).locator('.collection-edit__main')).toBeVisible();
    await expect(iframe(page)).toHaveCount(0);
  });

  test('a later save of the open page reaches the preview, which stays on', async ({ page }) => {
    await opensPage(page, 'Before');
    await send(page, 'Draft the launch post');
    await expect(pageTitle(page)).toHaveText('Before', { timeout: 30_000 });

    const id = new URL(page.url()).searchParams.get('panel')!.split('/').pop()!;

    chat.respond(
      {
        toolCalls: [
          {
            id: `call-${slug}-rename`,
            name: 'update_records',
            input: { collection: 'pages', id, data: { title: 'After' } },
          },
        ],
      },
      { text: 'I renamed the page.' },
    );

    await send(page, 'Rename it');
    await expect(page.getByText('I renamed the page.')).toBeVisible();
    await expect(pageTitle(page)).toHaveText('After', { timeout: 15_000 });
    await expect(recordPanel(page).locator('.collection-edit__main')).toBeHidden();
    expect(await editViewType(page)).toBe('default');
  });

  test('an open side panel stays as it was, and the change card and source chip open the record', async ({
    page,
  }) => {
    const me = await page.request.get('/api/users/me');
    const { user } = (await me.json()) as { user: { id: number | string } };

    chat.respond(
      {
        toolCalls: [
          {
            id: 'call-me',
            name: 'update_records',
            input: { collection: 'users', id: user.id, data: { name: 'Ada' } },
          },
        ],
      },
      { text: 'I renamed you.' },
    );

    await send(page, 'Rename me');
    await expect(page.getByText('I renamed you.')).toBeVisible();
    await expect(recordPanel(page)).toHaveCount(0);

    const run = page.locator('[data-part="run"]', { hasText: /updated|Update records/i }).last();
    await run.locator('.fb-part-run__toggle').click();
    await run.locator('.fb-tool-card__header', { hasText: 'Update records' }).click();
    await run.locator('.fb-record-change__title').click();
    await expect(recordPanel(page)).toBeVisible();
    await expect(iframe(page)).toHaveCount(0);

    createsPage('Second post');
    await send(page, 'Draft another post');
    await expect(page.getByText('I drafted the page.')).toBeVisible();
    await expect(iframe(page)).toHaveCount(0);
    expect(new URL(page.url()).searchParams.get('panel')).toMatch(/^record:users\//);

    await recordPanel(page).getByRole('button', { name: 'Close' }).first().click();
    await expect(recordPanel(page)).toHaveCount(0);
    await sourceChip(page, 'Second post').click();
    await expect(recordPanel(page).locator('.collection-edit__main')).toBeVisible();
    await expect(iframe(page)).toHaveCount(0);
  });
});

async function opensAThenB(page: Page) {
  const first = await savePage(page, 'Page A', `${slug}-a`);
  const second = await savePage(page, 'Page B', `${slug}-b`);

  respondOpening(first, `call-${slug}-a`, 'Page A is open.');
  await send(page, 'Open page A');
  await expect(pageTitle(page)).toHaveText('Page A', { timeout: 30_000 });
  respondOpening(second, `call-${slug}-b`, 'Page B is open.');

  return second;
}

async function showsB(page: Page, second: number | string, width: number) {
  await expect(page.getByText('Page B is open.')).toBeAttached();
  await expect(pageTitle(page)).toHaveText('Page B', { timeout: 30_000 });
  expect(answerTo(`call-${slug}-b`)).toEqual({ collection: 'pages', id: second, status: 'shown' });
  expect(new URL(page.url()).searchParams.get('panel')).toBe(`record:pages/${second}`);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    width,
  );
}

test.describe('asked to open another record beside the chat, at 1280 px', () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test('the panel switches to it with Back to the first, and the agent and the next message see it', async ({
    page,
  }) => {
    const second = await opensAThenB(page);

    await send(page, 'Now open page B');
    await showsB(page, second, 1280);
    await expect(page.getByRole('button', { name: 'Back to Page A' })).toBeVisible();

    chat.respond({ text: 'Noted.' });
    await send(page, 'What am I looking at?');
    await expect(page.getByText('Noted.')).toBeVisible();
    expect(JSON.stringify(chat.requests.at(-1)?.messages.at(-1))).toContain(`pages/${second}`);
  });
});

test.describe('asked to open two records on a phone, at 390 px', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('the sheet switches to the second with Back to the first, and the page fits', async ({
    page,
  }) => {
    const first = await savePage(page, 'Page A', `${slug}-a`);
    const second = await savePage(page, 'Page B', `${slug}-b`);

    chat.respond(
      {
        toolCalls: [
          { id: `call-${slug}-a`, name: 'open_record', input: { collection: 'pages', id: first } },
          { id: `call-${slug}-b`, name: 'open_record', input: { collection: 'pages', id: second } },
        ],
      },
      { text: 'Page B is open.' },
    );

    await send(page, 'Open page A, then page B');
    await showsB(page, second, 390);
    await expect(recordPanel(page)).toBeInViewport();
    await expect(page.getByRole('button', { name: 'Back to Page A' })).toBeVisible();
    expect(answerTo(`call-${slug}-a`)).toEqual({ collection: 'pages', id: first, status: 'shown' });
  });
});

test.describe('when the record asked for can not be shown', () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test('unsaved edits on A hold the open of B with no dialog, and its chip offers Open', async ({
    page,
  }) => {
    const second = await opensAThenB(page);

    await recordPanel(page).locator('#action-panel-live-preview').click();
    await recordPanel(page).locator('#field-title').fill('Page A edited');
    await send(page, 'Now open page B');

    await expect(page.getByText('Page B is open.')).toBeVisible();
    expect(answerTo(`call-${slug}-b`)).toEqual({
      collection: 'pages',
      id: second,
      status: 'held',
      reason: 'unsaved-changes',
      showing: 'Page A',
    });
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(recordPanel(page).locator('#field-title')).toHaveValue('Page A edited');
    await expect(sourceChip(page, 'Open Page B')).toHaveAccessibleDescription(
      'Not opened: you have unsaved changes on Page A',
    );
  });

  test('a record that does not exist answers unreadable and the turn finishes', async ({
    page,
  }) => {
    respondOpening(987_654_321, `call-${slug}-missing`, 'Told you what happened.');
    await send(page, 'Open page 987654321');

    await expect(page.getByText('Told you what happened.')).toBeVisible({ timeout: 15_000 });
    expect(answerTo(`call-${slug}-missing`)).toEqual({
      collection: 'pages',
      id: 987_654_321,
      status: 'unavailable',
      reason: 'unreadable',
    });
  });
});
