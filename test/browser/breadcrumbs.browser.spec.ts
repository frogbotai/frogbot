import { expect, type Page } from '@playwright/test';

import { startStubChatModel, type StubChatModel } from '../__helpers/shared/StubChatModel';
import { composerInput, fillComposer } from './__helpers/composer';
import { fetchMetadata, metadataValues } from './__helpers/metadata';
import { test } from './__helpers/questionTest';
import { signedOut } from './__helpers/signIn';
import {
  agentSlug,
  chatsSlug,
  hiddenSettings,
  insightsPath,
  reportsPath,
  robotSettings,
  tasksSlug,
  usersSlug,
} from './fixtures/question/shared';

type MarkedWindow = Window & {
  breadcrumbsMarker?: string;
  breadcrumbsLabels?: string[];
  breadcrumbsTitles?: string[];
  breadcrumbsTitleObserver?: MutationObserver;
};

const threadTitle = 'Refund policy question';
const firstMessage = 'Summarize the quarterly refund requests from enterprise customers';
const placeholderTitle = 'Summarize the quarterly refund requests from en…';
const generatedTitle = 'Quarterly refund summary';
const secondMessage = 'Forecast next quarter';
const secondGeneratedTitle = 'Quarterly forecast';
const renamedTitle = 'Enterprise refunds';
const taskTitle = 'Write the launch notes';

let model: StubChatModel;

const releases: Array<() => void> = [];

test.setTimeout(120_000);

test.use({ viewport: { width: 1600, height: 900 } });

test.beforeAll(async ({ modelPort }) => {
  model = await startStubChatModel(modelPort);
});

test.beforeEach(async ({ page }) => {
  model.reset();

  expect((await page.request.post('/api/browser/reset')).ok()).toBe(true);
});

test.afterEach(async ({ page }) => {
  releases.splice(0).forEach((release) => release());

  expect((await page.request.post('/api/browser/reset')).ok()).toBe(true);
});

test.afterAll(async () => {
  await model.close();
});

const stepNav = (page: Page) => page.locator('.app-header__step-nav');
const sidebar = (page: Page) => page.locator('.fb-nav-shell');
const recents = (page: Page) => page.locator('#frogbot-nav-section-recents');
const collectionsNav = (page: Page) => page.locator('#frogbot-nav-section-collections');
const settingsNav = (page: Page) => page.locator('.frogbot-settings-nav');
const viewSwitcher = (page: Page) => page.getByRole('navigation', { name: 'Collection views' });
const chatView = (page: Page) => page.locator('.frogbot-chat-view');
const threadPath = new RegExp(`/collections/${chatsSlug}/\\d+$`);

async function markChatView(page: Page) {
  await chatView(page).evaluate((element) => {
    element.setAttribute('data-breadcrumbs-marker', 'create');
  });
}

async function expectChatViewKept(page: Page) {
  await expect(chatView(page)).toHaveCount(1);
  await expect(chatView(page)).toHaveAttribute('data-breadcrumbs-marker', 'create');
}

async function chatCount(page: Page) {
  const response = await page.request.get(`/api/${chatsSlug}?depth=0`);

  expect(response.ok()).toBe(true);

  return (await response.json()).totalDocs as number;
}

const chatAgent = 'Questioner agent';

async function expectLabel(page: Page, ...segments: string[]) {
  await expect(stepNav(page)).toHaveText(['Dashboard', ...segments].join('/'));
}

async function expectChatLabel(page: Page, title?: string) {
  await expect(stepNav(page)).toHaveText(title ? `${chatAgent}/${title}` : chatAgent);
}

async function expectViewTitle(page: Page, title: string) {
  await expect(stepNav(page)).toHaveText(title);
  await expect(stepNav(page).locator('h1.fb-view-title')).toHaveText(title);
  await expect(page.locator('h1')).toHaveCount(1);
}

async function expectTabTitle(page: Page, text: string) {
  await expect.soft(page).toHaveTitle(`${text} - FrogBot`);
}

async function expectExactTabTitle(page: Page, title: string) {
  await expect.soft(page).toHaveTitle(title);
}

async function createChat(page: Page, title: string) {
  const response = await page.request.post(`/api/${chatsSlug}`, {
    data: { title, agent: agentSlug },
  });

  expect(response.ok()).toBe(true);

  return (await response.json()).doc.id as number | string;
}

async function openFirstPage(page: Page, path: string) {
  await page.goto(path);
  await expect(sidebar(page)).toHaveAttribute('data-nav-state', 'desktop-nav-open');

  await page.evaluate(() => {
    (window as MarkedWindow).breadcrumbsMarker = 'first-load';
  });
}

async function expectNoReload(page: Page) {
  expect(await page.evaluate(() => (window as MarkedWindow).breadcrumbsMarker)).toBe('first-load');
}

async function recordLabels(page: Page) {
  await page.evaluate(() => {
    const marked = window as MarkedWindow;
    const labels: string[] = [];

    const record = () => {
      const label = document.querySelector('.app-header__step-nav')?.textContent ?? '';

      if (labels.at(-1) !== label) labels.push(label);
    };

    marked.breadcrumbsLabels = labels;

    record();

    new MutationObserver(record).observe(document.body, {
      characterData: true,
      childList: true,
      subtree: true,
    });
  });
}

async function recordedLabels(page: Page) {
  return page.evaluate(() => (window as MarkedWindow).breadcrumbsLabels ?? []);
}

async function recordTitles(page: Page) {
  await page.evaluate(() => {
    const marked = window as MarkedWindow;
    const titles: string[] = [];

    marked.breadcrumbsTitleObserver?.disconnect();

    const record = () => {
      const title = document.title;

      if (titles.at(-1) !== title) titles.push(title);
    };

    marked.breadcrumbsTitles = titles;

    record();

    const observer = new MutationObserver(record);

    marked.breadcrumbsTitleObserver = observer;

    observer.observe(document.head, {
      characterData: true,
      childList: true,
      subtree: true,
    });
  });
}

async function recordedTitles(page: Page) {
  return page.evaluate(() => (window as MarkedWindow).breadcrumbsTitles ?? []);
}

async function send(page: Page, text: string) {
  await fillComposer(page, text);
  await composerInput(page).press('Enter');
}

function isNavigationTo(url: string, path: string) {
  const { pathname, searchParams } = new URL(url);

  return pathname === path && searchParams.has('_rsc');
}

async function holdNavigation(page: Page, path: string, hold: Promise<void>) {
  let settle!: () => void;

  const settled = new Promise<void>((resolve) => {
    settle = resolve;
  });

  await page.route(
    (url) => isNavigationTo(url.href, path),
    async (route) => {
      await hold;
      await route.continue().catch(() => undefined);
      settle();
    },
  );

  return { settled };
}

function held() {
  let release!: () => void;

  const hold = new Promise<void>((resolve) => {
    release = resolve;
  });

  releases.push(release);

  return { hold, release };
}

test('moving through chat, Settings, and a board labels each page without a reload', async ({
  page,
}) => {
  await createChat(page, threadTitle);

  await openFirstPage(page, `/collections/${usersSlug}`);
  await expectViewTitle(page, 'Users');

  await expectTabTitle(page, 'Users');

  await recordTitles(page);

  await recents(page).getByRole('link', { name: threadTitle, exact: true }).click();

  await expect(page).toHaveURL(new RegExp(`/collections/${chatsSlug}/\\d+$`));
  await expectChatLabel(page, threadTitle);

  await expectTabTitle(page, threadTitle);
  expect.soft((await recordedTitles(page)).slice(1)).not.toContain('Users - FrogBot');
  await recordTitles(page);

  await sidebar(page).getByRole('link', { name: 'New Chat', exact: true }).click();

  await expect(page).toHaveURL(new RegExp(`/collections/${chatsSlug}/create$`));
  await expect(composerInput(page)).toBeVisible();
  await expectChatLabel(page);

  await expectTabTitle(page, 'Creating - Chat');
  expect.soft((await recordedTitles(page)).slice(1)).not.toContain(`${threadTitle} - FrogBot`);

  await page.getByRole('button', { name: 'Account' }).click();
  await page.getByRole('menuitem', { name: 'Settings' }).click();

  await expect(page).toHaveURL(/\/settings\/collections$/);
  await expect(stepNav(page)).toHaveText('Dashboard/Collections');

  await expectTabTitle(page, 'Collections');
  expect.soft((await recordedTitles(page)).slice(1)).not.toContain(`${threadTitle} - FrogBot`);

  await settingsNav(page).getByRole('link', { name: robotSettings.label, exact: true }).click();

  await expect(page.getByTestId('robot-settings')).toBeVisible();
  await expect(stepNav(page)).toHaveText(`Dashboard/${robotSettings.label}`);

  await expectTabTitle(page, robotSettings.label);

  await settingsNav(page).getByRole('link', { name: 'Collections', exact: true }).click();

  await expect(page).toHaveURL(/\/settings\/collections$/);

  await expectTabTitle(page, 'Collections');
  await recordTitles(page);

  await page.locator(`#card-${tasksSlug} .card__click`).click();

  await expect(page).toHaveURL(new RegExp(`/collections/${tasksSlug}(\\?|$)`));
  await expectViewTitle(page, 'Tasks');

  await expectTabTitle(page, 'Tasks');
  expect.soft((await recordedTitles(page)).slice(1)).not.toContain('Collections - FrogBot');

  await viewSwitcher(page).getByRole('link', { name: 'Board', exact: true }).click();

  await expect(page).toHaveURL(new RegExp(`/collections/${tasksSlug}/board(\\?|$)`));
  await expectViewTitle(page, 'Tasks');

  await expectTabTitle(page, 'Tasks');

  await viewSwitcher(page).getByRole('link', { name: 'List', exact: true }).click();

  await expect(page).toHaveURL(new RegExp(`/collections/${tasksSlug}(\\?|$)`));
  await expectViewTitle(page, 'Tasks');
  await expectNoReload(page);

  await expectTabTitle(page, 'Tasks');
});

test('trash keeps its collection crumb and its own title row', async ({ page }) => {
  await openFirstPage(page, `/collections/${tasksSlug}/trash`);
  await expectLabel(page, 'Tasks', 'Trash');

  await expect(stepNav(page).getByRole('link', { name: 'Tasks', exact: true })).toHaveAttribute(
    'href',
    new RegExp(`/collections/${tasksSlug}$`),
  );
  await expect(stepNav(page).locator('h1')).toHaveCount(0);
  await expect(page.locator('main .list-header__title-and-actions h1')).toHaveText('Tasks');
  await expect(page.locator('h1')).toHaveCount(1);
  await expectTabTitle(page, 'Trash');
});

test('a labelled custom view follows its label and clears it on an unlabelled view', async ({
  page,
}) => {
  await openFirstPage(page, `/collections/${usersSlug}`);
  await expectViewTitle(page, 'Users');
  await expectTabTitle(page, 'Users');
  await recordTitles(page);

  await sidebar(page).getByRole('link', { name: 'Insights', exact: true }).click();

  await expect(page).toHaveURL(new RegExp(`${insightsPath}$`));
  await expect(page.getByRole('heading', { name: 'Insights' })).toBeVisible();
  await expectLabel(page, 'Insights');
  await expectTabTitle(page, 'Insights');
  expect.soft((await recordedTitles(page)).slice(1)).not.toContain('Users - FrogBot');

  await recordTitles(page);
  await sidebar(page).getByRole('link', { name: 'Reports', exact: true }).click();

  await expect(page).toHaveURL(new RegExp(`${reportsPath}$`));
  await expectLabel(page);
  await expectExactTabTitle(page, 'FrogBot');
  expect.soft((await recordedTitles(page)).slice(1)).not.toContain('Insights - FrogBot');
  await expectNoReload(page);
});

test('moving between threads follows the new label despite identical server metadata', async ({
  page,
}) => {
  const firstId = await createChat(page, threadTitle);
  const secondId = await createChat(page, secondGeneratedTitle);

  await openFirstPage(page, `/collections/${chatsSlug}/${firstId}`);
  await expectChatLabel(page, threadTitle);
  await expectTabTitle(page, threadTitle);
  await recordTitles(page);

  await recents(page).getByRole('link', { name: secondGeneratedTitle, exact: true }).click();

  await expect(page).toHaveURL(new RegExp(`/collections/${chatsSlug}/${secondId}$`));
  await expectChatLabel(page, secondGeneratedTitle);
  await expectTabTitle(page, secondGeneratedTitle);
  expect.soft((await recordedTitles(page)).slice(1)).not.toContain(`${threadTitle} - FrogBot`);
  await expectNoReload(page);
});

test('saving a new task labels its edit page with the task title', async ({ page }) => {
  await openFirstPage(page, `/collections/${tasksSlug}/create`);

  await expectTabTitle(page, 'Create New');
  await recordTitles(page);

  await page.locator('#field-title').fill(taskTitle);
  await page.locator('#action-save').click();

  await expect(page).toHaveURL(new RegExp(`/collections/${tasksSlug}/\\d+$`));
  await expectLabel(page, 'Tasks', taskTitle);
  await expectNoReload(page);

  await expectTabTitle(page, taskTitle);

  await expect(page.locator('head title:not([data-frogbot-tab-title])').first()).toHaveJSProperty(
    'textContent',
    'Editing - Task - FrogBot',
  );

  await expectTabTitle(page, taskTitle);
  expect.soft((await recordedTitles(page)).slice(1)).not.toContain('Create New - FrogBot');
});

test('a new chat label follows the placeholder, generated, and renamed titles', async ({
  page,
}) => {
  const diag: string[] = [];
  const now = () => Date.now() % 1_000_000;

  page.on('request', (r) => {
    if (/\/api\/(chats|frogbot\/chat\/suggest)/.test(r.url())) {
      diag.push(`${now()} > ${r.method()} ${r.url().slice(21, 60)} ${r.postData() ?? ''}`);
    }
  });

  page.on('requestfailed', (r) =>
    diag.push(`${now()} ! ${r.method()} ${r.url().slice(21, 60)} ${r.failure()?.errorText}`),
  );

  page.on('response', (r) => {
    if (/\/api\/(chats|frogbot\/chat\/suggest)/.test(r.url())) {
      void r.text().then(
        (t) =>
          diag.push(
            `${now()} < ${r.status()} ${r.request().method()} ${r.url().slice(21, 60)} ${t.slice(0, 0)}${(/"title":"[^"]*"/.exec(t) ?? [t.slice(0, 60)])[0]}`,
          ),
        () => {},
      );
    }
  });

  await page.addInitScript(() => {
    const w = window as unknown as { zz: string[] };
    w.zz = [];

    const at = () => Math.round(performance.timeOrigin + performance.now()) % 1_000_000;
    const own = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!;

    Object.defineProperty(HTMLInputElement.prototype, 'value', {
      ...own,
      set(this: HTMLInputElement, next: string) {
        if (this.getAttribute('aria-label') === 'Chat title') {
          const stack = (new Error().stack ?? '').replace(/https?:[^ \n]*chunks/g, '').split('\n');

          w.zz.push(
            `${at()} SET ${next} | was ${own.get!.call(this)} | ${stack.slice(1, 12).join(' < ')}`,
          );
        }

        own.set!.call(this, next);
      },
    });

    let last = '';

    setInterval(() => {
      const el = document.querySelector<HTMLInputElement>('input[aria-label="Chat title"]');
      if (!el) return;

      const key = Object.keys(el).find((name) => name.startsWith('__reactProps'));
      const props = key ? (el as unknown as Record<string, { value?: string }>)[key] : undefined;
      const tracker = (el as unknown as { _valueTracker?: { getValue: () => string } })
        ._valueTracker;

      const line = `dom=${own.get!.call(el)} props=${props?.value} tracker=${tracker?.getValue()}`;

      if (line === last) return;
      last = line;
      w.zz.push(`${at()} ${line}`);
    }, 4);

    for (const type of [
      'focusin',
      'focusout',
      'select',
      'input',
      'change',
      'beforeinput',
      'compositionstart',
      'compositionend',
      'pointerdown',
      'pointerup',
      'click',
      'keydown',
    ]) {
      window.addEventListener(
        type,
        (e) => {
          const el = e.target as HTMLInputElement;

          w.zz.push(
            `${Date.now() % 1_000_000} ${type} ${el.tagName} ${(el.getAttribute?.('aria-label') ?? el.textContent ?? '').slice(0, 24)} ${el.value ?? ''}`,
          );
        },
        true,
      );
    }
  });

  const reply = held();
  const title = held();
  const chatDocument = held();
  const chatDocumentPath = new RegExp(`/api/${chatsSlug}/\\d+\\?depth=0$`);

  model.respond({ text: 'Here is the summary.', hold: reply.hold });
  model.respondTitle({ text: generatedTitle, hold: title.hold });

  await openFirstPage(page, `/collections/${usersSlug}`);

  await sidebar(page).getByRole('link', { name: 'New Chat', exact: true }).click();

  await expect(composerInput(page)).toBeVisible();
  await expectChatLabel(page);

  await expectTabTitle(page, 'Creating - Chat');
  await recordTitles(page);

  await page.route(chatDocumentPath, async (route) => {
    await chatDocument.hold;
    await route.continue().catch(() => undefined);
  });

  await send(page, firstMessage);

  await expect(
    recents(page).getByRole('link', { name: placeholderTitle, exact: true }),
  ).toBeVisible();

  const chatDocumentRequest = page.waitForRequest(chatDocumentPath);

  reply.release();
  await chatDocumentRequest;

  await expectChatLabel(page);

  chatDocument.release();

  await expect(page.getByText('Here is the summary.', { exact: true })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/collections/${chatsSlug}/\\d+$`));
  await expectChatLabel(page, placeholderTitle);

  await page.unroute(chatDocumentPath);

  await expectTabTitle(page, placeholderTitle);

  title.release();

  await expect(async () => {
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(stepNav(page)).toHaveText(`${chatAgent}/${generatedTitle}`, { timeout: 1_000 });
  }).toPass();
  await expect(
    recents(page).getByRole('link', { name: generatedTitle, exact: true }),
  ).toBeVisible();

  await expectTabTitle(page, generatedTitle);

  const row = recents(page).locator('.fb-chat-row-actions__row', { hasText: generatedTitle });

  await row.hover();
  await row.getByRole('button', { name: 'Chat actions' }).click();
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  await page.getByRole('textbox', { name: 'Chat title' }).fill(renamedTitle);
  await page.getByRole('button', { name: 'Save', exact: true }).click();

  await expect(recents(page).getByRole('link', { name: renamedTitle, exact: true }))
    .toBeVisible()
    .catch(async (error) => {
      const events = await page.evaluate(() =>
        (window as unknown as { zz: string[] }).zz.slice(-80),
      );

      console.log(`DIAG\n${diag.slice(-24).join('\n')}\n--\n${events.join('\n')}\nEND`);
      throw error;
    });

  await expectChatLabel(page, renamedTitle);
  await expectNoReload(page);

  await expectTabTitle(page, renamedTitle);
  expect.soft((await recordedTitles(page)).slice(1)).not.toContain('Creating - Chat - FrogBot');

  await recordTitles(page);
  await collectionsNav(page).getByRole('link', { name: 'Users', exact: true }).click();

  await expectViewTitle(page, 'Users');
  await expectTabTitle(page, 'Users');
  expect.soft((await recordedTitles(page)).slice(1)).not.toContain(`${renamedTitle} - FrogBot`);

  await recordTitles(page);
  await sidebar(page).getByRole('link', { name: 'Insights', exact: true }).click();

  await expectLabel(page, 'Insights');
  await expectTabTitle(page, 'Insights');
  expect.soft((await recordedTitles(page)).slice(1)).not.toContain('Users - FrogBot');
  await expectNoReload(page);
});

test('a new chat is listed first under Today in Recents while its reply is held', async ({
  page,
}) => {
  const reply = held();

  model.respond({ text: 'Here is the summary.', hold: reply.hold });

  await createChat(page, threadTitle);
  await openFirstPage(page, `/collections/${usersSlug}`);

  await sidebar(page).getByRole('link', { name: 'New Chat', exact: true }).click();
  await expect(composerInput(page)).toBeVisible();

  await send(page, firstMessage);

  const today = recents(page).locator('.fb-recent-chats__group', {
    has: page.locator('.fb-recent-chats__group-label', { hasText: /^Today$/ }),
  });

  await expect(today.locator('.fb-recent-chats__item').first()).toHaveText(placeholderTitle);
  await expect(page.getByText('Here is the summary.', { exact: true })).toHaveCount(0);

  reply.release();

  await expect(page.getByText('Here is the summary.', { exact: true })).toBeVisible();
});

test('a chat with a blank title uses Untitled in the tab', async ({ page }) => {
  const chatId = await createChat(page, ' \n\t ');

  await openFirstPage(page, `/collections/${chatsSlug}/${chatId}`);
  await recordTitles(page);

  await expectChatLabel(page, 'Untitled');
  await expectTabTitle(page, 'Untitled');
  expect(await recordedTitles(page)).not.toContain(' - FrogBot');
});

test('New Chat after a new thread clears the screen and sends the next message to another chat', async ({
  page,
}) => {
  const firstTitle = held();
  const secondTitle = held();

  model.respond({ text: 'Here is the summary.' }, { text: 'Here is the forecast.' });

  model.respondTitle(
    { text: generatedTitle, hold: firstTitle.hold },
    { text: secondGeneratedTitle, hold: secondTitle.hold },
  );

  await openFirstPage(page, `/collections/${usersSlug}`);

  await sidebar(page).getByRole('link', { name: 'New Chat', exact: true }).click();

  await expect(composerInput(page)).toBeVisible();

  await send(page, firstMessage);

  await expect(page.getByText('Here is the summary.', { exact: true })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/collections/${chatsSlug}/\\d+$`));
  await expectChatLabel(page, placeholderTitle);

  const firstPath = new URL(page.url()).pathname;

  await expectTabTitle(page, placeholderTitle);
  await recordTitles(page);

  await sidebar(page).getByRole('link', { name: 'New Chat', exact: true }).click();

  await expect(page).toHaveURL(new RegExp(`/collections/${chatsSlug}/create$`));
  await expect(page.getByText('Here is the summary.', { exact: true })).toHaveCount(0);
  await expectChatLabel(page);

  await expectTabTitle(page, 'Creating - Chat');

  firstTitle.release();

  await expect(async () => {
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));

    await expect(
      recents(page).getByRole('link', { name: generatedTitle, exact: true }),
    ).toBeVisible({ timeout: 1_000 });
  }).toPass();

  await expectChatLabel(page);

  await expectTabTitle(page, 'Creating - Chat');
  expect.soft((await recordedTitles(page)).slice(1)).not.toContain(`${generatedTitle} - FrogBot`);
  expect.soft((await recordedTitles(page)).slice(1)).not.toContain(`${placeholderTitle} - FrogBot`);

  await send(page, secondMessage);

  await expect(page.getByText('Here is the forecast.', { exact: true })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/collections/${chatsSlug}/\\d+$`));
  await expect(page).not.toHaveURL(new RegExp(`${firstPath}$`));
  await expect(page.getByText(firstMessage, { exact: true })).toHaveCount(0);
  await expect(page.getByText('Here is the summary.', { exact: true })).toHaveCount(0);
  await expectChatLabel(page, secondMessage);

  await expect(
    recents(page).getByRole('link', { name: generatedTitle, exact: true }),
  ).toHaveAttribute('href', firstPath);
  await expect(
    recents(page).getByRole('link', { name: secondMessage, exact: true }),
  ).toHaveAttribute('href', new URL(page.url()).pathname);

  await expectNoReload(page);

  await expectTabTitle(page, secondMessage);
});

test('Back after New Chat from a new thread shows the first conversation again', async ({
  page,
}) => {
  const title = held();

  model.respond({ text: 'Here is the summary.' });
  model.respondTitle({ text: generatedTitle, hold: title.hold });

  await openFirstPage(page, `/collections/${usersSlug}`);

  await sidebar(page).getByRole('link', { name: 'New Chat', exact: true }).click();

  await expect(composerInput(page)).toBeVisible();

  await send(page, firstMessage);

  await expect(chatView(page).getByText('Here is the summary.', { exact: true })).toBeVisible();
  await expect(page).toHaveURL(threadPath);
  await expectChatLabel(page, placeholderTitle);

  const threadURL = page.url();

  await expectTabTitle(page, placeholderTitle);
  await recordTitles(page);

  await sidebar(page).getByRole('link', { name: 'New Chat', exact: true }).click();

  await expect(page).toHaveURL(new RegExp(`/collections/${chatsSlug}/create$`));
  await expect(chatView(page).getByText('Here is the summary.', { exact: true })).toHaveCount(0);
  await expectChatLabel(page);

  await expectTabTitle(page, 'Creating - Chat');
  expect.soft((await recordedTitles(page)).slice(1)).not.toContain(`${placeholderTitle} - FrogBot`);

  await recordLabels(page);
  await recordTitles(page);

  await page.goBack();

  await expect(page).toHaveURL(threadURL);
  await expect(chatView(page).getByText(firstMessage, { exact: true })).toBeVisible();
  await expect(chatView(page).getByText('Here is the summary.', { exact: true })).toBeVisible();
  await expectChatLabel(page, placeholderTitle);

  const shown = ['Dashboard', '', chatAgent, `${chatAgent}/${placeholderTitle}`];
  const labels = await recordedLabels(page);

  expect(labels.filter((label) => !shown.includes(label))).toEqual([]);
  expect(await chatCount(page)).toBe(1);
  await expectNoReload(page);

  await expectTabTitle(page, placeholderTitle);

  await expect(page.locator('head title:not([data-frogbot-tab-title])').first()).toHaveJSProperty(
    'textContent',
    'Editing - Chat - FrogBot',
  );

  await expectTabTitle(page, placeholderTitle);
  expect.soft((await recordedTitles(page)).slice(1)).not.toContain('Creating - Chat - FrogBot');
});

test('a navigation replaced before it finishes never shows its label', async ({ page }) => {
  const tasks = held();
  const tasksPath = `/collections/${tasksSlug}`;

  await openFirstPage(page, `/collections/${usersSlug}`);
  await expectViewTitle(page, 'Users');
  await recordLabels(page);
  await recordTitles(page);

  const { settled } = await holdNavigation(page, tasksPath, tasks.hold);
  const tasksRequest = page.waitForRequest((request) => isNavigationTo(request.url(), tasksPath));

  await collectionsNav(page).getByRole('link', { name: 'Tasks', exact: true }).click();
  await tasksRequest;
  await sidebar(page).getByRole('link', { name: 'Reports', exact: true }).click();

  await expect(page.getByRole('heading', { name: 'Reports' })).toBeVisible();
  await expectLabel(page);

  tasks.release();
  await settled;

  await expect(page).toHaveURL(new RegExp(`${reportsPath}$`));
  await expectLabel(page);

  const labels = await recordedLabels(page);

  expect(labels[0]).toBe('Users');
  expect(labels).not.toContainEqual(expect.stringContaining('Tasks'));
  await expectNoReload(page);

  await expectExactTabTitle(page, 'FrogBot');
  expect.soft((await recordedTitles(page)).slice(1)).not.toContain('Tasks - FrogBot');
  expect.soft((await recordedTitles(page)).slice(1)).not.toContain('Users - FrogBot');
});

test('the first conversation stays on screen after a new chat moves to its thread page', async ({
  page,
}) => {
  model.respond({ text: 'Here is the summary.' });
  model.respondTitle({ text: generatedTitle });

  await openFirstPage(page, `/collections/${usersSlug}`);

  await sidebar(page).getByRole('link', { name: 'New Chat', exact: true }).click();

  await expect(composerInput(page)).toBeVisible();

  await markChatView(page);
  await recordLabels(page);
  await send(page, firstMessage);

  await expect(page).toHaveURL(threadPath);
  await expectChatViewKept(page);
  await expect(chatView(page).getByText(firstMessage, { exact: true })).toBeVisible();
  await expect(chatView(page).getByText('Here is the summary.', { exact: true })).toBeVisible();
  await expectChatLabel(page, generatedTitle);

  await expect(
    recents(page).getByRole('link', { name: generatedTitle, exact: true }),
  ).toBeVisible();

  const shown = [
    'Dashboard',
    '',
    chatAgent,
    `${chatAgent}/${placeholderTitle}`,
    `${chatAgent}/${generatedTitle}`,
  ];

  const labels = await recordedLabels(page);

  expect(labels.filter((label) => !shown.includes(label))).toEqual([]);
  await expectNoReload(page);
});

test('a message sent right after the first reply continues the same chat', async ({ page }) => {
  model.respond({ text: 'Here is the summary.' }, { text: 'Here is the forecast.' });

  await openFirstPage(page, `/collections/${usersSlug}`);

  await sidebar(page).getByRole('link', { name: 'New Chat', exact: true }).click();

  await expect(composerInput(page)).toBeVisible();

  await markChatView(page);
  await send(page, firstMessage);

  await expect(chatView(page).getByText('Here is the summary.', { exact: true })).toBeVisible();
  await expect(page).toHaveURL(threadPath);

  await send(page, secondMessage);

  await expect(chatView(page).getByText('Here is the forecast.', { exact: true })).toBeVisible();
  await expect(page).toHaveURL(threadPath);
  await expectChatViewKept(page);
  await expect(chatView(page).getByText(firstMessage, { exact: true })).toBeVisible();
  await expect(chatView(page).getByText('Here is the summary.', { exact: true })).toBeVisible();
  await expect(chatView(page).getByText(secondMessage, { exact: true })).toBeVisible();
  await expect(chatView(page).getByText('Here is the forecast.', { exact: true })).toBeVisible();
  expect(await chatCount(page)).toBe(1);
  await expectNoReload(page);
});

test('a reply streaming on the new thread page stays on screen until it finishes', async ({
  page,
}) => {
  const forecast = held();

  model.respond(
    { text: 'Here is the summary.' },
    { text: 'Here is the forecast.', hold: forecast.hold },
  );

  await openFirstPage(page, `/collections/${usersSlug}`);

  await sidebar(page).getByRole('link', { name: 'New Chat', exact: true }).click();

  await expect(composerInput(page)).toBeVisible();

  await markChatView(page);
  await send(page, firstMessage);

  await expect(chatView(page).getByText('Here is the summary.', { exact: true })).toBeVisible();
  await expect(page).toHaveURL(threadPath);

  await send(page, secondMessage);

  await expect.poll(() => model.requests.length).toBe(2);
  await expectChatViewKept(page);
  await expect(chatView(page).getByText(secondMessage, { exact: true })).toBeVisible();

  forecast.release();

  await expect(chatView(page).getByText('Here is the forecast.', { exact: true })).toBeVisible();
  await expect(chatView(page).getByText('Here is the summary.', { exact: true })).toBeVisible();
  await expect(page).toHaveURL(threadPath);
  expect(await chatCount(page)).toBe(1);
});

test('stopping the first reply keeps the new chat and continues it with the next message', async ({
  page,
}) => {
  const summary = held();
  const title = held();

  model.respond(
    { text: 'Here is the summary.', hold: summary.hold },
    { text: 'Here is the forecast.' },
  );

  model.respondTitle({ text: generatedTitle, hold: title.hold });

  await openFirstPage(page, `/collections/${usersSlug}`);

  await sidebar(page).getByRole('link', { name: 'New Chat', exact: true }).click();

  await expect(composerInput(page)).toBeVisible();

  await markChatView(page);
  await send(page, firstMessage);

  await expect.poll(() => model.requests.length).toBe(1);

  await page.getByRole('button', { name: 'Stop', exact: true }).click();

  await expect(page).toHaveURL(threadPath);
  await expectChatViewKept(page);
  await expect(chatView(page).getByText(firstMessage, { exact: true })).toBeVisible();
  await expectChatLabel(page, placeholderTitle);

  const stoppedPath = new URL(page.url()).pathname;

  summary.release();

  await send(page, secondMessage);

  await expect(chatView(page).getByText('Here is the forecast.', { exact: true })).toBeVisible();
  await expect(chatView(page).getByText(firstMessage, { exact: true })).toBeVisible();
  await expect(chatView(page).getByText('Here is the summary.', { exact: true })).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`${stoppedPath}$`));
  expect(await chatCount(page)).toBe(1);
  await expectNoReload(page);
});

test('Back from a new thread returns to the page before the new chat and Forward restores it', async ({
  page,
}) => {
  const title = held();

  model.respond({ text: 'Here is the summary.' });
  model.respondTitle({ text: generatedTitle, hold: title.hold });

  await openFirstPage(page, reportsPath);

  await expect(page.getByRole('heading', { name: 'Reports' })).toBeVisible();

  await sidebar(page).getByRole('link', { name: 'New Chat', exact: true }).click();

  await expect(composerInput(page)).toBeVisible();

  await markChatView(page);
  await send(page, firstMessage);

  await expect(page).toHaveURL(threadPath);
  await expectChatViewKept(page);
  await expectChatLabel(page, placeholderTitle);

  const threadURL = page.url();

  await expectTabTitle(page, placeholderTitle);
  await recordTitles(page);

  await page.goBack();

  await expect(page).toHaveURL(new RegExp(`${reportsPath}$`));
  await expect(page.getByRole('heading', { name: 'Reports' })).toBeVisible();
  await expectLabel(page);

  await expectExactTabTitle(page, 'FrogBot');
  expect.soft((await recordedTitles(page)).slice(1)).not.toContain(`${placeholderTitle} - FrogBot`);

  await recordTitles(page);

  await page.goForward();

  await expect(page).toHaveURL(threadURL);
  await expect(chatView(page).getByText('Here is the summary.', { exact: true })).toBeVisible();
  await expectChatLabel(page, placeholderTitle);
  await expectNoReload(page);

  await expectTabTitle(page, placeholderTitle);

  await expect(page.locator('head title:not([data-frogbot-tab-title])').first()).toHaveJSProperty(
    'textContent',
    'Editing - Chat - FrogBot',
  );

  await expectTabTitle(page, placeholderTitle);
  expect.soft((await recordedTitles(page)).slice(1)).not.toContain('FrogBot');
});

test.describe('server titles', () => {
  const pages = [
    { path: '/settings/collections', text: 'Collections', title: 'Collections - FrogBot' },
    {
      path: `/settings/${robotSettings.path}`,
      text: robotSettings.label,
      title: `${robotSettings.label} - FrogBot`,
    },
    { path: `/settings/${hiddenSettings.path}`, text: 'Settings', title: 'Settings - FrogBot' },
    { path: '/settings/does-not-exist', text: 'Settings', title: 'Settings - FrogBot' },
    { path: reportsPath, text: 'FrogBot', title: 'FrogBot' },
  ];

  for (const { path, text, title } of pages) {
    test(`${path} serves the title ${title} with matching metadata`, async ({ page }) => {
      const metadata = await fetchMetadata(page.request, path);

      expect(metadata.titles).toEqual([title]);
      expect(metadata).toMatchObject({ ogTitle: text, description: text, keywords: text });
    });
  }

  test('Settings and custom views serve no Payload in their titles or metadata', async ({
    page,
  }) => {
    const values = await Promise.all(
      pages.map(async ({ path }) => metadataValues(await fetchMetadata(page.request, path))),
    );

    expect(values.flat().filter((value) => value.includes('Payload'))).toEqual([]);
  });

  test('a Settings entry the user cannot open keeps its label out of the metadata', async ({
    page,
  }) => {
    const metadata = await fetchMetadata(page.request, `/settings/${hiddenSettings.path}`);

    const leaked = metadataValues(metadata).filter((value) => value.includes(hiddenSettings.label));

    expect(leaked).toEqual([]);
  });

  test('a signed-out request for a Settings entry reveals neither its label nor Payload', async ({
    baseURL,
    playwright,
  }) => {
    const request = await playwright.request.newContext({ baseURL, storageState: signedOut });
    const metadata = await fetchMetadata(request, `/settings/${robotSettings.path}`);

    await request.dispose();

    expect(metadata.titles).toHaveLength(1);

    const leaked = metadataValues(metadata).filter(
      (value) => value.includes(robotSettings.label) || value.includes('Payload'),
    );

    expect(leaked).toEqual([]);
  });
});

test('opening a hidden Settings path shows Page not found under a Settings tab title', async ({
  page,
}) => {
  await page.goto(`/settings/${hiddenSettings.path}`);

  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  await expect(stepNav(page)).toHaveText('Dashboard/Settings');
  await expectTabTitle(page, 'Settings');
});
