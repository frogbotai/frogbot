import { expect, type Page } from '@playwright/test';

import { startStubChatModel, type StubChatModel } from '../__helpers/shared/StubChatModel';
import { composerInput, fillComposer } from './__helpers/composer';
import { test } from './__helpers/questionTest';
import {
  agentSlug,
  chatsSlug,
  detailAgentSlugs,
  searchAgentSlug,
} from './fixtures/question/shared';

let model: StubChatModel;

test.use({ viewport: { width: 1280, height: 900 } });

test.beforeAll(async ({ modelPort }) => {
  model = await startStubChatModel(modelPort);
});

test.beforeEach(async ({ page }) => {
  model.reset();

  expect((await page.request.post('/api/browser/reset')).ok()).toBe(true);
});

test.afterAll(async () => {
  await model.close();
});

const agentsNav = (page: Page) => page.locator('#frogbot-nav-section-agents');
const title = (page: Page) => page.locator('.app-header__step-nav .fb-chat-title');
const chatView = (page: Page) => page.locator('.frogbot-chat-view');
const agentPath = `/agents/${agentSlug}`;

async function createChat(page: Page, agent: string, chatTitle: string) {
  const response = await page.request.post(`/api/${chatsSlug}`, {
    data: { title: chatTitle, agent },
  });

  expect(response.ok()).toBe(true);

  return (await response.json()).doc.id as number | string;
}

test('the sidebar links to each agent page, leaving out an agent with admin.page false', async ({
  page,
}) => {
  await page.goto(`/collections/${chatsSlug}`);

  await expect(agentsNav(page).getByRole('link', { name: 'Questioner agent' })).toHaveAttribute(
    'href',
    agentPath,
  );
  await expect(
    agentsNav(page).getByRole('link', { name: searchAgentSlug, exact: true }),
  ).toHaveAttribute('href', `/agents/${searchAgentSlug}`);
  await expect(agentsNav(page).getByRole('link', { name: detailAgentSlugs.verbose })).toHaveCount(
    0,
  );
});

test('an agent page is locked to its agent and opens on its home', async ({ page }) => {
  await page.goto(agentPath);

  await expect(title(page).locator('.fb-agent-label')).toHaveText('Questioner agent');
  await expect(title(page).getByRole('button')).toHaveCount(0);

  const home = chatView(page).locator('.fb-agent-home');

  await expect(home.getByRole('heading', { name: 'Questioner agent' })).toBeVisible();
  await expect(home).toContainText('Asks the right questions before it plans your work.');

  await home.getByRole('button', { name: 'Review my brief' }).click();

  await expect(composerInput(page)).toHaveText('Review my brief');
  await expect(composerInput(page)).toBeFocused();
  await expect(agentsNav(page).getByRole('link', { name: 'Questioner agent' })).toHaveAttribute(
    'aria-current',
    'page',
  );
});

test('the first message keeps the chat on the agent page and lists it under the agent', async ({
  page,
}) => {
  model.respond({ text: 'Here is the plan.' });
  model.respondTitle({ text: 'Launch plan' });

  await page.goto(agentPath);
  await fillComposer(page, 'Plan the launch');
  await composerInput(page).press('Enter');

  await expect(chatView(page).getByText('Here is the plan.', { exact: true })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`${agentPath}/\\d+$`));
  await expect(title(page).locator('.fb-agent-label')).toHaveText('Questioner agent');

  const chat = agentsNav(page).getByRole('link', { name: 'Launch plan' });

  await expect(chat).toHaveAttribute('href', new URL(page.url()).pathname);

  await page.reload();

  await expect(chatView(page).getByText('Here is the plan.', { exact: true })).toBeVisible();
  await expect(title(page)).toContainText('Launch plan');
});

test("the agent's recents leave out other agents' chats", async ({ page }) => {
  await createChat(page, agentSlug, 'Questioner chat');
  await createChat(page, searchAgentSlug, 'Searcher chat');

  await page.goto(agentPath);

  await expect(agentsNav(page).getByRole('link', { name: 'Questioner chat' })).toBeVisible();
  await expect(agentsNav(page).getByRole('link', { name: 'Searcher chat' })).toHaveCount(0);
});

test('an agent without a page, and another agent’s chat, are not found', async ({ page }) => {
  const other = await createChat(page, searchAgentSlug, 'Searcher chat');

  for (const path of [
    `/agents/${detailAgentSlugs.verbose}`,
    '/agents/missing',
    `${agentPath}/${other}`,
    `${agentPath}/${other}/extra`,
  ]) {
    await page.goto(path);

    await expect(page.getByText('Nothing found')).toBeVisible();
    await expect(chatView(page)).toHaveCount(0);
  }
});

test('New chat keeps its agent picker', async ({ page }) => {
  await page.goto(`/collections/${chatsSlug}/create`);

  await expect(title(page).getByRole('button')).toHaveCount(1);
  await expect(chatView(page).locator('.fb-agent-home')).toHaveCount(0);
});
