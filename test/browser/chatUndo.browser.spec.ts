import path from 'node:path';

import { expect, type Page } from '@playwright/test';

import { startStubChatModel, type StubChatModel } from '../__helpers/shared/StubChatModel';
import { composerInput, fillComposer } from './__helpers/composer';
import { test } from './__helpers/questionTest';
import { chatsSlug, dealEditorSlug, dealsSlug } from './fixtures/question/shared';

const shots = process.env.CHAT_UNDO_SCREENSHOTS;
const before = process.env.CHAT_UNDO_BEFORE === '1';

test.use({ deviceScaleFactor: shots ? 2 : 1 });
test.setTimeout(180_000);

const dec16 = '2026-12-16T12:00:00.000Z';
const dec18 = '2026-12-18T12:00:00.000Z';

let model: StubChatModel;

test.beforeAll(async ({ modelPort }) => {
  model = await startStubChatModel(modelPort);
});

test.afterEach(async ({ page }) => {
  expect((await page.request.post('/api/browser/reset')).ok()).toBe(true);
});

test.afterAll(async () => {
  await model.close();
});

type Deal = { id: number | string; closeDate?: string; stage?: string; notes?: string | null };

const card = (page: Page) =>
  page.locator('.fb-message-list [data-part="tool"]', { hasText: 'Update records' });

const row = (page: Page, field: string) =>
  card(page).locator('.fb-record-changes__row', { hasText: field });

async function deal(page: Page, id: Deal['id']): Promise<Deal> {
  const response = await page.request.get(`/api/${dealsSlug}/${id}?draft=true&depth=0`);

  expect(response.ok()).toBe(true);

  return (await response.json()) as Deal;
}

async function teammateSaves(page: Page, id: Deal['id'], data: Partial<Deal>) {
  const response = await page.request.patch(`/api/${dealsSlug}/${id}?draft=true`, { data });

  expect(response.ok()).toBe(true);
}

async function startEdit(page: Page) {
  expect((await page.request.post('/api/browser/reset')).ok()).toBe(true);

  const created = await page.request.post(`/api/${dealsSlug}?draft=true`, {
    data: { title: 'Harbor renewal', closeDate: dec16, stage: 'qualified' },
  });

  expect(created.ok()).toBe(true);

  const { id } = ((await created.json()) as { doc: Deal }).doc;

  const chat = await page.request.post(`/api/${chatsSlug}`, {
    data: { title: 'Harbor renewal', agent: dealEditorSlug },
  });

  expect(chat.ok()).toBe(true);

  model.reset();

  model.respond(
    {
      toolCalls: [
        {
          id: 'edit-1',
          name: 'update_records',
          input: { collection: dealsSlug, id, data: { closeDate: dec18, stage: 'proposal' } },
        },
      ],
    },
    { text: 'Moved the close date to Dec 18 and the stage to Proposal.' },
  );

  await page.goto(`/collections/${chatsSlug}/${((await chat.json()) as { doc: Deal }).doc.id}`);
  await fillComposer(page, 'Move Harbor renewal to Proposal, closing Dec 18.');
  await composerInput(page).press('Enter');
  await expect(page.getByText('Moved the close date to Dec 18')).toBeVisible();

  return id;
}

async function agentEdits(page: Page) {
  const id = await startEdit(page);

  await expect(
    row(page, 'Close date').getByRole('button', { name: 'Undo Close date' }),
  ).toBeEnabled();

  return id;
}

test('Undo sets back one field, keeps the other edit and a later note, and stays Undone after a reload', async ({
  page,
}) => {
  const id = await agentEdits(page);

  await expect(row(page, 'Close date')).toContainText('Dec 16');
  await expect(row(page, 'Close date')).toContainText('Dec 18');
  await expect(row(page, 'Stage')).toContainText('Qualified');
  await expect(row(page, 'Stage')).toContainText('Proposal');

  await teammateSaves(page, id, { notes: 'Call Maya on Monday.' });
  await row(page, 'Close date').getByRole('button', { name: 'Undo Close date' }).click();

  await expect(row(page, 'Close date').getByText('✓ Undone')).toBeVisible();
  await expect(row(page, 'Close date').getByRole('button')).toHaveCount(0);
  await expect(row(page, 'Stage').getByRole('button', { name: 'Undo Stage' })).toBeVisible();

  expect(await deal(page, id)).toMatchObject({
    closeDate: dec16,
    stage: 'proposal',
    notes: 'Call Maya on Monday.',
  });

  await page.reload();

  await expect(row(page, 'Close date').getByText('✓ Undone')).toBeVisible();
  await expect(row(page, 'Stage').getByRole('button', { name: 'Undo Stage' })).toBeVisible();
});

test('leaves a field a teammate changed since, and says what it holds now', async ({ page }) => {
  const id = await agentEdits(page);

  await teammateSaves(page, id, { closeDate: '2026-12-21T12:00:00.000Z' });
  await row(page, 'Close date').getByRole('button', { name: 'Undo Close date' }).click();

  await expect(row(page, 'Close date').getByText('Changed since')).toBeVisible();
  await expect(row(page, 'Close date')).toContainText('Now Dec 21. Left as it is.');
  await expect(row(page, 'Close date').getByText('✓ Undone')).toHaveCount(0);

  expect((await deal(page, id)).closeDate).toBe('2026-12-21T12:00:00.000Z');
});

const views: Array<[number, number, 'light' | 'dark']> = [
  [1280, 800, 'light'],
  [1280, 800, 'dark'],
  [375, 812, 'light'],
  [375, 812, 'dark'],
];

async function shoot(page: Page, width: number, theme: string) {
  await page.mouse.move(0, 0);

  await page.locator('.fb-message-list').screenshot({
    path: path.join(shots!, `undo-${before ? 'before' : 'after'}-${width}-${theme}.png`),
  });
}

async function setTheme(page: Page, theme: string) {
  await page.evaluate((value) => document.documentElement.setAttribute('data-theme', value), theme);
}

test('screenshots the rows for the PR', async ({ page }) => {
  test.skip(!shots || before, 'Set CHAT_UNDO_SCREENSHOTS to a folder to save the PR screenshots.');

  for (const [width, height, theme] of views) {
    await page.setViewportSize({ width, height });

    const id = await agentEdits(page);

    await setTheme(page, theme);
    await row(page, 'Stage').getByRole('button', { name: 'Undo Stage' }).click();
    await expect(row(page, 'Stage').getByText('✓ Undone')).toBeVisible();
    await teammateSaves(page, id, { closeDate: '2026-12-21T12:00:00.000Z' });
    await row(page, 'Close date').getByRole('button', { name: 'Undo Close date' }).click();
    await expect(row(page, 'Close date').getByText('Changed since')).toBeVisible();
    await shoot(page, width, theme);
  }
});

test('screenshots the chat before this change, for the PR', async ({ page }) => {
  test.skip(!shots || !before, 'Set CHAT_UNDO_BEFORE=1 on the base branch for the before shots.');

  for (const [width, height, theme] of views) {
    await page.setViewportSize({ width, height });
    await startEdit(page);
    await setTheme(page, theme);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await shoot(page, width, theme);
  }
});
