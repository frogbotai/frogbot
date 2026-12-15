import path from 'node:path';

import { expect, type Page } from '@playwright/test';

import { startStubChatModel, type StubChatModel } from '../__helpers/shared/StubChatModel';
import { composerInput, fillComposer } from './__helpers/composer';
import { test } from './__helpers/questionTest';
import { chatsSlug, todoChatPath } from './fixtures/question/shared';

const shots = process.env.CHAT_TODO_SCREENSHOTS;

test.use({ deviceScaleFactor: shots ? 2 : 1 });
test.setTimeout(180_000);

type Status = 'completed' | 'in_progress' | 'pending';

const five = [
  'Read the bulk delete code',
  'Write a failing test for the toast',
  'Fix the toast wording',
  'Run the browser tests',
  'Open the pull request',
];

const nine = [
  'Read the bulk delete code',
  'Find where the toast is built',
  'Check Payload’s wording',
  'Write a failing test for the toast',
  'Fix the toast wording',
  'Update the delete dialog',
  'Run the browser tests',
  'Take screenshots',
  'Open the pull request',
];

const steps = (names: string[], active: number): Array<{ content: string; status: Status }> =>
  names.map((content, index) => ({
    content,
    status: index < active ? 'completed' : index === active ? 'in_progress' : 'pending',
  }));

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

const thread = (page: Page) => page.locator('.fb-message-list');
const pinned = (page: Page) => page.locator('.fb-chat__composer > .fb-todo-pinned');
const header = (page: Page) => pinned(page).locator('.fb-tool-card__header');
const taskList = (page: Page) =>
  thread(page).locator('[data-part="tool"]:visible', { hasText: 'Task List' });

async function startPlan(page: Page, todos: ReturnType<typeof steps>) {
  let release = () => {};

  const hold = new Promise<void>((resolve) => {
    release = resolve;
  });

  model.reset();

  model.respond(
    {
      text: 'I’ll trace the toast, write a test that fails first, then fix it.',
      toolCalls: [{ id: 'plan-1', name: 'write_todos', input: { todos } }],
    },
    { text: 'Fixed. The toast now says “2 deals moved to the trash”.', hold },
  );

  expect((await page.request.post('/api/browser/reset')).ok()).toBe(true);

  await page.goto(`/collections/${chatsSlug}/create`);
  await fillComposer(page, 'The bulk delete toast says the wrong thing. Can you fix it?');
  await composerInput(page).press('Enter');
  await expect(pinned(page)).toBeVisible();

  return release;
}

async function openSaved(page: Page, state: 'done' | 'failed') {
  expect((await page.request.post('/api/browser/reset')).ok()).toBe(true);

  const created = await page.request.post(`/api${todoChatPath}?state=${state}`);

  expect(created.ok()).toBe(true);

  const { chatId } = (await created.json()) as { chatId: string | number };

  await page.goto(`/collections/${chatsSlug}/${chatId}`);
  await expect(taskList(page).first()).toBeVisible();
}

test('pins the active step above the composer while the turn runs, and leaves the Task List card when it ends', async ({
  page,
}) => {
  const release = await startPlan(page, steps(five, 2));

  await expect(page.locator('.fb-chat__composer > :first-child')).toHaveClass(/fb-todo-pinned/);
  await expect(pinned(page).locator('.fb-tool-card__title')).toHaveText('Fix the toast wording');
  await expect(pinned(page).locator('.fb-tool-card__subtitle')).toHaveText('3 of 5');
  await expect(header(page)).toHaveAttribute('aria-expanded', 'false');

  await header(page).click();

  const active = pinned(page).locator('li[data-active]');

  await expect(pinned(page).getByRole('listitem')).toHaveCount(5);
  await expect(active).toHaveText('Fix the toast wording');
  await expect(active.locator('.fb-glow-spinner')).toBeVisible();
  await expect(active.locator('.fb-todo-tool__content')).toHaveCSS('font-weight', '600');

  release();

  await expect(thread(page).getByText('2 deals moved to the trash')).toBeVisible();
  await expect(pinned(page)).toHaveCount(0);
  await expect(taskList(page)).toHaveCount(1);
  await expect(taskList(page).locator('.fb-tool-card__subtitle')).toHaveText('5 steps');
});

test('folds the earlier finished steps of a long list, in the pinned card and the chat', async ({
  page,
}) => {
  const release = await startPlan(page, steps(nine, 5));

  await expect(pinned(page).locator('.fb-tool-card__subtitle')).toHaveText('6 of 9');
  await header(page).click();

  const fold = pinned(page).locator('.fb-todo-tool__fold');

  await expect(fold).toHaveText('3 earlier steps');
  await expect(pinned(page).getByRole('listitem')).toHaveCount(6);
  await expect(pinned(page).getByRole('listitem').first()).toHaveText(
    'Write a failing test for the toast',
  );

  await fold.click();

  await expect(fold).toHaveText('Hide earlier steps');
  await expect(pinned(page).getByRole('listitem')).toHaveCount(9);

  await taskList(page).locator('.fb-tool-card__header').click();

  await expect(taskList(page).locator('.fb-todo-tool__fold')).toHaveText('Hide earlier steps');
  await expect(taskList(page).getByRole('listitem')).toHaveCount(9);

  release();
  await expect(pinned(page)).toHaveCount(0);
});

for (const [width, height] of [
  [1280, 800],
  [375, 812],
] as const) {
  test(`the open pinned card shows every step of a nine-step list, with an up chevron to hide the earlier ones, at ${width}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });

    const release = await startPlan(page, steps(nine, 5));

    await header(page).click();

    const fold = pinned(page).locator('.fb-todo-tool__fold');

    await expect(fold.locator('.lucide-chevron-down-icon')).toBeVisible();
    await fold.click();
    await expect(fold.locator('.lucide-chevron-up-icon')).toBeVisible();
    await expect(fold.locator('.lucide-chevron-down-icon')).toHaveCount(0);

    const body = pinned(page).locator('.fb-todo-pinned__body');

    await expect(pinned(page).getByRole('listitem')).toHaveCount(9);
    await expect
      .poll(() => body.evaluate((element) => element.scrollHeight - element.clientHeight))
      .toBeLessThanOrEqual(0);

    for (const item of await pinned(page).getByRole('listitem').all()) {
      await expect(item).toBeInViewport({ ratio: 1 });
    }

    release();
    await expect(pinned(page)).toHaveCount(0);
  });
}

test('a saved chat shows no pinned card, one Task List card for its turn, and a failed write as its error', async ({
  page,
}) => {
  await openSaved(page, 'done');

  await expect(pinned(page)).toHaveCount(0);
  await expect(taskList(page)).toHaveCount(1);
  await expect(taskList(page).locator('.fb-tool-card__subtitle')).toHaveText('3 steps');

  await openSaved(page, 'failed');

  const failed = thread(page).locator('[data-part="tool"][data-status="error"]');

  await expect(failed).toContainText('The chat could not be saved.');
  await expect(failed.locator('.fb-todo-tool__items')).toHaveCount(0);
});

type Release = () => void;

const prepare: Record<
  'closed' | 'open' | 'unfolded' | 'done',
  (page: Page, release: Release) => Promise<void>
> = {
  closed: async () => {},
  open: async (page) => {
    await header(page).click();
  },
  unfolded: async (page) => {
    await header(page).click();
    await pinned(page).locator('.fb-todo-tool__fold').click();
  },
  done: async (page, release) => {
    release();
    await expect(pinned(page)).toHaveCount(0);
  },
};

test('screenshots every state the mockup shows', async ({ page }) => {
  test.skip(!shots, 'Set CHAT_TODO_SCREENSHOTS to a folder to save the PR screenshots.');

  const states: Array<[string, number, string[], keyof typeof prepare]> = [
    ['collapsed', 2, five, 'closed'],
    ['expanded', 2, five, 'open'],
    ['long', 5, nine, 'open'],
    ['longopen', 5, nine, 'unfolded'],
    ['done', 2, five, 'done'],
  ];

  const views: Array<[number, number, 'light' | 'dark']> = [
    [1280, 800, 'light'],
    [1280, 800, 'dark'],
    [375, 812, 'light'],
  ];

  for (const [name, active, names, view] of states) {
    for (const [width, height, theme] of views) {
      await page.setViewportSize({ width, height });

      const release = await startPlan(page, steps(names, active));

      await page.evaluate(
        (value) => document.documentElement.setAttribute('data-theme', value),
        theme,
      );

      await prepare[view](page, release);
      await expect(page.locator('.fb-chat__composer')).toBeVisible();
      await page.mouse.move(0, 0);
      await page.screenshot({ path: path.join(shots!, `${name}-${width}-${theme}.png`) });

      release();
    }
  }
});
