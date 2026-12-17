import { expect, type Page, test } from '@playwright/test';

import { startStubChatModel, type StubChatModel } from '../__helpers/shared/StubChatModel';
import { composerInput, fillComposer } from './__helpers/composer';
import { modelPort } from './fixtures/live-preview/src/shared';

const viewport = { width: 1440, height: 900 };

let chat: StubChatModel;
let slug = '';

const recordPanel = (page: Page) => page.locator('.fb-record-panel--embedded');
const iframe = (page: Page) => recordPanel(page).locator('#live-preview-iframe');
const fields = (page: Page) => recordPanel(page).locator('.collection-edit__main');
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

async function createPage(page: Page, title: string): Promise<number | string> {
  const response = await page.request.post('/api/pages', { data: { title, slug } });

  expect(response.ok()).toBe(true);

  return ((await response.json()) as { doc: { id: number | string } }).doc.id;
}

async function myId(page: Page): Promise<number | string> {
  const response = await page.request.get('/api/users/me');

  return ((await response.json()) as { user: { id: number | string } }).user.id;
}

async function send(page: Page, text: string) {
  await fillComposer(page, text);
  await composerInput(page).press('Enter');
}

function calls(name: string, input: Record<string, unknown>, text: string) {
  let release = () => {};

  const hold = new Promise<void>((resolve) => {
    release = resolve;
  });

  chat.respond({ toolCalls: [{ id: `call-${name}-${Date.now()}`, name, input }] }, { text, hold });

  return release;
}

async function sendHeld(page: Page, text: string, title: string, release: () => void) {
  await send(page, text);
  await expect(sourceChip(page, title)).toBeVisible();
  release();
}

const opens = (collection: string, id: number | string) =>
  calls('open_record', { collection, id }, 'Here it is.');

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
  await page.request.delete(`/api/pages?where[slug][equals]=${slug}`);
});

test.afterAll(async () => {
  await chat.close();
});

test.describe('the agent opens a record beside the chat with open_record', () => {
  test('a page opens in Live Preview at the panel width, and the saved view stays the same', async ({
    page,
  }) => {
    const id = await createPage(page, 'Launch post');

    await sendHeld(page, 'Show me the launch post', 'Launch post', opens('pages', id));

    await expect(page.getByText('Here it is.')).toBeVisible();
    await expect(iframe(page)).toBeVisible();
    await expect(pageTitle(page)).toHaveText('Launch post', { timeout: 30_000 });
    await expect(fields(page)).toBeHidden();

    const frame = await iframe(page).boundingBox();
    const body = await recordPanel(page).boundingBox();

    expect(frame!.width).toBeGreaterThan(body!.width - 4);
    expect(await editViewType(page)).toBe('default');
    expect(new URL(page.url()).searchParams.get('panel')).toBe(`record:pages/${id}`);

    await recordPanel(page).locator('#action-panel-live-preview').click();
    await expect(fields(page)).toBeVisible();
    await expect.poll(() => editViewType(page)).toBe('default');

    await page.reload();
    await expect(fields(page)).toBeVisible();
    await expect(iframe(page)).toHaveCount(0);
  });

  test('a later save of the open page reaches the preview, which stays on', async ({ page }) => {
    const id = await createPage(page, 'Before');

    await sendHeld(page, 'Show me the page', 'Before', opens('pages', id));
    await expect(pageTitle(page)).toHaveText('Before', { timeout: 30_000 });

    chat.respond(
      {
        toolCalls: [
          {
            id: `call-rename-${slug}`,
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
    await expect(fields(page)).toBeHidden();
    expect(await editViewType(page)).toBe('default');
  });

  test("saving a page opens nothing, and its chip opens it in the person's own view", async ({
    page,
  }) => {
    const release = calls(
      'create_record',
      { collection: 'pages', data: { title: 'Quiet draft', slug } },
      'I drafted the page.',
    );

    await sendHeld(page, 'Draft a page', 'Quiet draft', release);
    await expect(page.getByText('I drafted the page.')).toBeVisible();
    await expect(recordPanel(page)).toHaveCount(0);

    await sourceChip(page, 'Quiet draft').click();
    await expect(fields(page)).toBeVisible();
    await expect(iframe(page)).toHaveCount(0);
  });

  test('a record without Live Preview opens in the form', async ({ page }) => {
    const id = await myId(page);

    await sendHeld(page, 'Show me my account', String(id), opens('users', id));

    await expect(page.getByText('Here it is.')).toBeVisible();
    await expect(fields(page)).toBeVisible();
    await expect(iframe(page)).toHaveCount(0);
  });

  test('an open side panel stays as it was, and the chip opens the record', async ({ page }) => {
    const me = await myId(page);

    await sendHeld(page, 'Show me my account', String(me), opens('users', me));
    await expect(fields(page)).toBeVisible();

    const id = await createPage(page, 'Second post');

    await sendHeld(page, 'Show me the second post', 'Second post', opens('pages', id));
    await expect(page.getByText('Here it is.')).toHaveCount(2);
    await expect(iframe(page)).toHaveCount(0);
    expect(new URL(page.url()).searchParams.get('panel')).toBe(`record:users/${me}`);

    await recordPanel(page).getByRole('button', { name: 'Close' }).first().click();
    await expect(recordPanel(page)).toHaveCount(0);
    await sourceChip(page, 'Second post').click();
    await expect(fields(page)).toBeVisible();
    await expect(iframe(page)).toHaveCount(0);
  });
});
