import { expect, type Page, test } from '@playwright/test';

import { startStubChatModel, type StubChatModel } from '../__helpers/shared/StubChatModel';
import { composerInput, fillComposer } from './__helpers/composer';
import {
  agentSlug,
  chatsSlug,
  modelPort,
  researchPort,
  sources,
} from './fixtures/deep-research/shared';

const queries = JSON.stringify({ queries: [{ query: 'how far frogs jump', goal: 'Distances.' }] });
const learnings = JSON.stringify({
  learnings: [`Frogs jump 20 times their length [${sources[0].url}]`],
  followUps: [],
});

const report = 'Frogs jump about 20 times their body length [1].';

let chat: StubChatModel;
let research: StubChatModel;
const releases: Array<() => void> = [];

test.setTimeout(120_000);

test.beforeAll(async () => {
  chat = await startStubChatModel(modelPort);
  research = await startStubChatModel(researchPort);
});

test.beforeEach(async ({ page }) => {
  chat.reset();
  research.reset();
  expect((await page.request.post('/api/browser/reset')).ok()).toBe(true);
  await page.goto(`/collections/${chatsSlug}/create`);
  await expect(composerInput(page)).toBeVisible();
});

test.afterEach(() => {
  for (const release of releases.splice(0)) release();
});

test.afterAll(async () => {
  await chat.close();
  await research.close();
});

async function startResearch(page: Page) {
  chat.respond(
    {
      toolCalls: [
        {
          id: 'call-1',
          name: 'deep_research',
          input: { question: 'How far can frogs jump?', title: 'Frog report' },
        },
      ],
    },
    { text: 'It is running. The card shows progress.' },
  );

  await fillComposer(page, 'Research how far frogs jump');

  const reply = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === `/api/agents/${agentSlug}` &&
      response.request().method() === 'POST',
  );

  await composerInput(page).press('Enter');
  expect(await (await reply).finished()).toBeNull();
  await expect(page.getByText('It is running. The card shows progress.')).toBeVisible();

  return page.locator('[data-part="tool"]').filter({ hasText: 'Frog report' });
}

function held() {
  let release = () => undefined as void;
  const hold = new Promise<void>((resolve) => {
    release = resolve;
  });

  releases.push(release);

  return { hold, release };
}

test('opens the finished report beside the chat, with linked citations', async ({ page }) => {
  research.respondTitle({ text: queries }, { text: learnings }, { text: report });

  const card = await startResearch(page);

  await expect(card).toContainText('1 source', { timeout: 30_000 });
  await card.getByRole('button', { name: 'Open Frog report' }).click();

  const panel = page.locator('.fb-deep-research__panel');

  await expect(panel.getByRole('heading', { name: 'Frog report' })).toBeVisible();
  await expect(panel.getByRole('link', { name: '[1]' }).first()).toHaveAttribute(
    'href',
    sources[0].url,
  );
  await expect(panel.getByRole('button', { name: 'Copy' })).toBeVisible();
  await expect(panel.getByRole('link', { name: 'Download .md' })).toBeVisible();
  await expect(page).toHaveURL(/panel=tool/);
});

test('opens a running card by keyboard, and shows the queries and the latest sources in the panel', async ({
  page,
}) => {
  const { hold, release } = held();

  research.respondTitle({ text: queries }, { text: learnings, hold }, { text: report });

  const card = await startResearch(page);
  const open = card.getByRole('button', { name: 'Open Frog report' });

  await expect(card).toContainText('2 sources', { timeout: 30_000 });
  await expect(open).toHaveAccessibleDescription('Running 2 sources');
  await expect(card.locator('.fb-glow-spinner')).toHaveCount(1);
  await expect(card.getByRole('button')).toHaveCount(1);
  await expect(card.getByText(/Notify me/)).toHaveCount(0);

  await open.focus();
  await page.keyboard.press('Enter');

  const panel = page.locator('.fb-deep-research__panel');

  await expect(panel.locator('.fb-deep-research__status .fb-glow-spinner')).toBeVisible();
  await expect(open).toHaveCount(0);

  await expect(panel.getByText('how far frogs jump', { exact: true })).toBeVisible();
  await expect(panel.getByRole('link', { name: sources[1].title })).toBeVisible();
  await expect(panel.getByText('leaps.invalid')).toBeVisible();

  release();

  await expect(panel.getByRole('heading', { name: 'Frog report' })).toBeVisible({
    timeout: 30_000,
  });
});

test('asks before stopping from the panel, then shows the run as stopped with Try again', async ({
  page,
}) => {
  const { hold } = held();

  research.respondTitle({ text: queries, hold });

  const card = await startResearch(page);

  await expect(card.getByRole('button', { name: 'Stop', exact: true })).toHaveCount(0);
  await card.getByRole('button', { name: 'Open Frog report' }).click();

  const panel = page.locator('.fb-deep-research__panel');

  await panel.getByRole('button', { name: 'Stop', exact: true }).click();
  await expect(panel.getByText('Stop this research?')).toBeVisible();
  await panel.getByRole('button', { name: 'Stop and discard' }).click();

  await expect(card).toHaveAttribute('data-status', 'stopped');
  await expect(card).toContainText('Stopped:');
  await expect(card.getByRole('button', { name: 'Try again' })).toBeVisible();
});
