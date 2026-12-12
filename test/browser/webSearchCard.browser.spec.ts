import { expect, type Page } from '@playwright/test';

import { test } from './__helpers/questionTest';
import {
  chatsSlug,
  ownSearchAgentSlug,
  searchAgentSlug,
  searchChatPath,
} from './fixtures/question/shared';

async function openSearchChat(page: Page, agent: string) {
  const created = await page.request.post(`/api${searchChatPath}`, { data: { agent } });

  expect(created.ok()).toBe(true);

  await page.goto(`/collections/${chatsSlug}/${(await created.json()).chatId}`);
  await expect(page.getByText('Here is what I found.')).toBeVisible();

  const line = page.locator('[data-part="run"] .fb-part-run__toggle');

  await line.click();
  await expect(line).toHaveAttribute('aria-expanded', 'true');
}

test.afterEach(async ({ page }) => {
  expect((await page.request.post('/api/browser/reset')).ok()).toBe(true);
});

test("a Brave search shows the piece's card with its results, not JSON", async ({ page }) => {
  await openSearchChat(page, searchAgentSlug);

  const card = page.locator('[data-part="tool"]');

  await expect(card.locator('.fb-tool-card__title')).toHaveText('Searched the web');
  await expect(card.locator('.fb-tool-card__subtitle')).toHaveText('tree frogs · 2 results');

  await card.locator('.fb-tool-card__header').click();

  await expect(card.locator('.fb-link-list__title')).toHaveText(['Tree frog', 'Frog care']);
  await expect(card.locator('.fb-link-list__snippet')).toHaveText([
    'A tree frog spends most of its life in trees.',
    'Feeding & housing.',
  ]);
  await expect(card).not.toContainText('show_strict_warning');
});

test("an app's own tool for the slug replaces the piece's card", async ({ page }) => {
  await openSearchChat(page, ownSearchAgentSlug);

  const card = page.locator('[data-part="tool"]');

  await expect(card.locator('.fb-tool-card__title')).not.toHaveText('Searched the web');
  await card.locator('.fb-tool-card__header').click();
  await expect(card).toContainText('show_strict_warning');
  await expect(card.locator('.fb-link-list')).toHaveCount(0);
});
