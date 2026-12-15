import { expect, type Page, test } from '@playwright/test';

import {
  startStubChatModel,
  type StubChatModel,
  type StubChatResponse,
} from '../__helpers/shared/StubChatModel';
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

function createsAndOpensPage(page: Page, title: string) {
  let release = () => {};

  const opening: StubChatResponse = { hold: new Promise((resolve) => (release = resolve)) };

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
    opening,
    { text: 'I drafted the page.' },
  );

  return async () => {
    let id: number | string | undefined;

    await expect
      .poll(async () => {
        const response = await page.request.get(`/api/pages?where[slug][equals]=${slug}&depth=0`);
        id = ((await response.json()) as { docs: Array<{ id: number | string }> }).docs[0]?.id;

        return id;
      })
      .toBeDefined();

    opening.toolCalls = [
      { id: `call-${slug}-open`, name: 'open_record', input: { collection: 'pages', id } },
    ];

    release();
  };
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
  await page.request.delete(`/api/pages?where[slug][equals]=${slug}`);
});

test.afterAll(async () => {
  await chat.close();
});

test.describe('the agent opens a saved record beside the chat', () => {
  test('a page it creates and opens shows in Live Preview, and the saved view stays the same', async ({
    page,
  }) => {
    const open = createsAndOpensPage(page, 'Launch post');
    await send(page, 'Draft the launch post');
    await open();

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

  test('a later save of the open page reaches the preview, which stays on', async ({ page }) => {
    const pagesStream = page.waitForResponse(
      (response) =>
        response.url().includes('/frogbot/changes?') &&
        new URL(response.url()).searchParams.get('collections')!.split(',').includes('pages'),
    );

    const open = createsAndOpensPage(page, 'Before');
    await send(page, 'Draft the launch post');
    await open();
    await expect(page.getByText('I drafted the page.')).toBeVisible();
    await expect(pageTitle(page)).toHaveText('Before', { timeout: 30_000 });
    await pagesStream;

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

  test('an open side panel stays as it was, and the source chip opens the record', async ({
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

    await page.locator('[data-part="source-document"]').first().click();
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
