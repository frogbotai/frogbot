import { expect, type Page, test } from '@playwright/test';

import { startStubChatModel, type StubChatModel } from '../__helpers/shared/StubChatModel';
import { setAdminTheme } from './__helpers/adminTheme';
import { composerInput, fillComposer } from './__helpers/composer';
import { chatsSlug, modelPort } from './fixtures/deep-research/shared';

const paragraph =
  'If I had a personal passion project, it would be a tiny public library of practical tools: templates, checklists and small documents that help people do ordinary things better. Not a big product. Just a set of useful pieces that each solve one small problem at a time and do it well.';

const content = `# Passion project\n\n## Overview\n\n${paragraph}\n\nA good tool can make someone feel less stuck in two minutes. It turns a vague task into a clear next step.`;

let chat: StubChatModel;

test.setTimeout(90_000);

test.beforeAll(async () => {
  chat = await startStubChatModel(modelPort);
});

test.beforeEach(async ({ page }) => {
  chat.reset();
  await setAdminTheme(page, 'dark');
  expect((await page.request.post('/api/browser/reset')).ok()).toBe(true);
  await page.goto(`/collections/${chatsSlug}/create`);
  await expect(composerInput(page)).toBeVisible();
});

test.afterAll(async () => {
  await chat.close();
});

async function openDocument(page: Page, markdown = content) {
  chat.respond(
    {
      toolCalls: [
        {
          id: 'call-1',
          name: 'artifact_create',
          input: { kind: 'document', title: 'Passion project', content: markdown },
        },
      ],
    },
    { text: 'I wrote the document.' },
  );

  await fillComposer(page, 'Write about a passion project');
  await composerInput(page).press('Enter');
  await expect(page.getByText('I wrote the document.')).toBeVisible();

  const editor = page.getByRole('textbox', { name: 'Document' });
  const open = page.getByRole('button', { name: 'Open Created Passion project' });

  await expect(editor.or(open)).toBeVisible();
  if (await open.isVisible()) await open.click();
  await expect(editor).toBeVisible();

  return editor;
}

async function selectText(page: Page, text: string) {
  const box = await page
    .getByText(text, { exact: false })
    .last()
    .evaluate((node, wanted) => {
      const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);

      for (let current = walker.nextNode(); current; current = walker.nextNode()) {
        const at = current.textContent?.indexOf(wanted) ?? -1;

        if (at < 0) continue;

        const range = document.createRange();

        range.setStart(current, at);
        range.setEnd(current, at + wanted.length);
        const rects = range.getClientRects();
        const first = rects[0];
        const last = rects[rects.length - 1];

        return {
          x1: first.left + 1,
          y1: first.top + first.height / 2,
          x2: last.right - 1,
          y2: last.top + last.height / 2,
        };
      }

      return null;
    }, text);

  if (!box) throw new Error(`"${text}" is not on the page`);

  await page.mouse.move(box.x1, box.y1);
  await page.mouse.down();
  await page.mouse.move(box.x2, box.y2, { steps: 5 });
  await page.mouse.up();

  return box;
}

test('caps the document at a readable measure when the panel is expanded', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });

  const editor = await openDocument(page);

  await page.getByRole('button', { name: 'Expand' }).click();

  const width = await editor.evaluate((node) => node.getBoundingClientRect().width);
  const panel = await page
    .locator('.fb-artifact-panel')
    .evaluate((node) => node.getBoundingClientRect().width);

  expect(panel).toBeGreaterThan(800);
  expect(width).toBe(576);
  await page.screenshot({ path: test.info().outputPath('document-expanded-dark.png') });
});

test('a selection shows the toolbar above it, and Bold bolds it', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });

  await openDocument(page);
  await page.getByRole('button', { name: 'Expand' }).click();

  const toolbar = page.getByRole('toolbar', { name: 'Formatting' });

  await expect(toolbar).toBeHidden();

  const box = await selectText(page, 'It turns a vague task into a clear next step.');

  await expect(toolbar).toBeVisible();

  const bar = await toolbar.boundingBox();

  expect(bar).not.toBeNull();
  expect(bar!.y + bar!.height).toBeLessThanOrEqual(box.y1);
  await page.screenshot({ path: test.info().outputPath('document-toolbar-dark.png') });

  await toolbar.getByRole('button', { name: 'Bold' }).click();

  await expect(
    page.locator('.fb-document__bold', { hasText: 'It turns a vague task' }),
  ).toBeVisible();
  await expect(toolbar.getByRole('button', { name: 'Bold' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('Ask moves focus to the chat with the selection attached', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });

  await openDocument(page);
  await selectText(page, 'a clear next step');

  await page
    .getByRole('toolbar', { name: 'Formatting' })
    .getByRole('button', { name: /Ask/ })
    .click();

  await expect(composerInput(page)).toBeFocused();
  await expect(page.getByRole('list', { name: 'Context' })).toBeHidden();
  await expect(page.getByRole('toolbar', { name: 'Formatting' })).toBeHidden();
});

test('Text style turns the line into a heading', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });

  await openDocument(page);
  await selectText(page, 'A good tool');

  const toolbar = page.getByRole('toolbar', { name: 'Formatting' });

  await toolbar.getByRole('button', { name: 'Text' }).click();
  await page.getByRole('menuitem', { name: 'Heading 2' }).click();

  await expect(page.locator('.fb-document__h2', { hasText: 'A good tool' })).toBeVisible();
});

test('in a scrolled panel, a selection at the top gets the toolbar below it, not under the bar', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });

  const filler = Array.from(
    { length: 30 },
    (_, index) => `Filler paragraph ${index + 1} with enough words to wrap a line in the panel.`,
  ).join('\n\n');

  await openDocument(page, `# Long\n\n${filler}\n\nTarget sentence sits here.\n\n${filler}`);

  const scroller = await page.getByText('Target sentence sits here.').evaluate((node) => {
    const body = node.closest<HTMLElement>('.fb-chat-panel__body');

    if (!body) return null;

    body.scrollTop += node.getBoundingClientRect().top - body.getBoundingClientRect().top - 12;

    return body.getBoundingClientRect().top;
  });

  expect(scroller).not.toBeNull();

  const box = await selectText(page, 'Target sentence');
  const toolbar = page.getByRole('toolbar', { name: 'Formatting' });

  await expect(toolbar).toBeVisible();

  const bar = await toolbar.boundingBox();

  expect(bar!.y).toBeGreaterThanOrEqual(scroller!);
  expect(bar!.y).toBeGreaterThan(box.y1);
  await page.screenshot({ path: test.info().outputPath('document-toolbar-scrolled.png') });
});

test('a link typed without a scheme gets https://', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });

  await openDocument(page);
  await selectText(page, 'A good tool');

  await page
    .getByRole('toolbar', { name: 'Formatting' })
    .getByRole('button', { name: 'Link' })
    .click();

  await page.getByRole('textbox', { name: 'Link address' }).fill('example.com');
  await page.keyboard.press('Enter');

  await expect(page.locator('.fb-document__link', { hasText: 'A good tool' })).toHaveAttribute(
    'href',
    'https://example.com',
  );
});

test('clicking outside the document hides the toolbar', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });

  await openDocument(page);
  await selectText(page, 'A good tool');

  const toolbar = page.getByRole('toolbar', { name: 'Formatting' });

  await expect(toolbar).toBeVisible();
  await composerInput(page).click();
  await expect(toolbar).toBeHidden();
});

test('clicking the chat while the link field is open hides the toolbar', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });

  await openDocument(page);
  await selectText(page, 'A good tool');

  const toolbar = page.getByRole('toolbar', { name: 'Formatting' });

  await toolbar.getByRole('button', { name: 'Link' }).click();
  await page.getByRole('textbox', { name: 'Link address' }).click();
  await composerInput(page).click();
  await expect(composerInput(page)).toBeFocused();
  await expect(toolbar).toBeHidden();
});

const table = '# Plan\n\n| Task | Owner | Due |\n| :--- | :---: | ---: |\n| Ship | Ana | Fri |';

async function savedMarkdown(page: Page): Promise<string> {
  const response = await page.request.get(
    '/api/frogbot-chat-artifacts?limit=1&sort=-updatedAt&depth=0',
  );

  const { docs } = (await response.json()) as { docs: { content: unknown }[] };

  return String(docs[0]?.content);
}

async function cellAction(page: Page, cell: string, action: string, by: 'menu' | 'right-click') {
  const target = page.locator('.fb-document__cell', { hasText: cell }).first();

  if (by === 'right-click') {
    await target.click({ button: 'right' });
  } else {
    await target.click();
    await page.getByRole('button', { name: 'Table actions' }).click();
  }

  await page.getByRole('menuitem', { name: action }).click();
}

test('Insert table puts a table with a header row after the selected line', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });

  await openDocument(page);
  await selectText(page, 'A good tool');

  await page
    .getByRole('toolbar', { name: 'Formatting' })
    .getByRole('button', { name: 'Insert table' })
    .click();

  await page.keyboard.type('Step');
  await page.keyboard.press('Tab');
  await page.keyboard.type('Owner');

  await expect(page.locator('.fb-document__table th')).toHaveCount(3);
  await expect(page.locator('.fb-document__table td')).toHaveCount(6);
  await expect
    .poll(() => savedMarkdown(page))
    .toContain('| Step | Owner |  |\n| --- | --- | --- |');
});

test('the cell menu and right-click edit rows and columns, and the table survives a reload', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });

  await openDocument(page, table);
  await page.getByRole('button', { name: 'Expand' }).click();

  await cellAction(page, 'Ana', 'Insert column left', 'menu');
  await page.screenshot({ path: test.info().outputPath('document-table-dark.png') });
  await cellAction(page, 'Ship', 'Insert row below', 'right-click');
  await page.locator('.fb-document__table tr').last().locator('td').first().click();
  await page.keyboard.type('Plan');
  await cellAction(page, 'Due', 'Delete column', 'right-click');
  await cellAction(page, 'Ship', 'Delete row', 'menu');

  const expected = '# Plan\n\n| Task |  | Owner |\n| :--- | --- | :---: |\n| Plan |  |  |';

  await expect.poll(() => savedMarkdown(page)).toBe(expected);

  await page.reload();
  await expect(page.locator('.fb-document__cell', { hasText: 'Plan' })).toBeVisible();
  await expect(page.locator('.fb-document__table th')).toHaveCount(3);
  expect(await savedMarkdown(page)).toBe(expected);
});

test('Tab in the last cell adds a row, and the hover button adds a column', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });

  await openDocument(page, table);

  await page.locator('.fb-document__cell', { hasText: 'Fri' }).click();
  await page.keyboard.press('End');
  await page.keyboard.press('Tab');
  await page.keyboard.type('Next');

  await page.locator('.fb-document__cell', { hasText: 'Due' }).hover();
  await page.getByRole('button', { name: 'Add column' }).click();

  await expect
    .poll(() => savedMarkdown(page))
    .toBe(
      '# Plan\n\n| Task | Owner | Due |  |\n| :--- | :---: | ---: | --- |\n| Ship | Ana | Fri |  |\n| Next |  |  |  |',
    );
});

function center(box: { x: number; y: number; width: number; height: number }) {
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

for (const [name, cell] of [
  ['Add row', 'Ship'],
  ['Add column', 'Due'],
] as const) {
  test(`the ${name} button stays while the mouse moves to it`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });

    await openDocument(page, table);

    const from = await page.locator('.fb-document__cell', { hasText: cell }).first().boundingBox();

    await page.mouse.move(center(from!).x, center(from!).y);

    const button = page.getByRole('button', { name, exact: true });

    await expect(button).toBeVisible();

    const box = await button.boundingBox();

    await page.mouse.move(center(box!).x, center(box!).y, { steps: 12 });
    await expect(button).toBeVisible();
    await page.mouse.click(center(box!).x, center(box!).y);

    await expect
      .poll(() => savedMarkdown(page))
      .toContain(name === 'Add row' ? '| Ship | Ana | Fri |\n|  |  |  |' : '| Due |  |');
  });
}

test('Escape on the Shift+F10 cell menu returns focus to the editor', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });

  const editor = await openDocument(page, table);

  await page.locator('.fb-document__cell', { hasText: 'Ana' }).click();
  await page.keyboard.press('Shift+F10');
  await expect(page.getByRole('menu')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toBeHidden();
  expect(await editor.evaluate((node) => node.contains(document.activeElement))).toBe(true);
});
