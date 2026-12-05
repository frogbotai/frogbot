import { mkdirSync } from 'node:fs';
import path from 'node:path';

import { type Browser, expect, type Page, test, type TestInfo } from '@playwright/test';

import { setAdminTheme } from './__helpers/adminTheme';
import { content, openChat, send } from './__helpers/dojoChat';
import { agentSlug } from './fixtures/dojo/shared';

const evidence = process.env.CHAT_WORKING_TIME_EVIDENCE;

const time = (page: Page) => page.locator('.fb-working__time');

async function scriptLongTurn(page: Page) {
  await page.addInitScript((agent) => {
    const steps: Array<[number, Record<string, unknown>]> = [
      [0, { type: 'start' }],
      [0, { type: 'start-step' }],
      [0, { type: 'tool-input-start', toolCallId: 't1', toolName: 'search_notes', dynamic: true }],
      [
        200,
        {
          type: 'tool-input-available',
          toolCallId: 't1',
          toolName: 'search_notes',
          input: { query: 'launch plan' },
          dynamic: true,
        },
      ],
      [
        5800,
        { type: 'tool-output-available', toolCallId: 't1', output: { notes: 3 }, dynamic: true },
      ],
      [0, { type: 'finish-step' }],
      [0, { type: 'start-step' }],
      [0, { type: 'reasoning-start', id: 'r1' }],
      [500, { type: 'reasoning-delta', id: 'r1', delta: 'Comparing the three notes. ' }],
      [4500, { type: 'reasoning-end', id: 'r1' }],
      [0, { type: 'tool-input-start', toolCallId: 't2', toolName: 'read_note', dynamic: true }],
      [
        200,
        {
          type: 'tool-input-available',
          toolCallId: 't2',
          toolName: 'read_note',
          input: { id: 2 },
          dynamic: true,
        },
      ],
      [
        4800,
        { type: 'tool-output-available', toolCallId: 't2', output: { ok: true }, dynamic: true },
      ],
      [0, { type: 'finish-step' }],
      [0, { type: 'start-step' }],
      [0, { type: 'text-start', id: 'x1' }],
      ...Array.from({ length: 6 }, (_, index): [number, Record<string, unknown>] => [
        500,
        { type: 'text-delta', id: 'x1', delta: `The launch plan, part ${index + 1}. ` },
      ]),
      [0, { type: 'text-end', id: 'x1' }],
      [0, { type: 'finish-step' }],
      [0, { type: 'finish' }],
    ];

    const original = window.fetch.bind(window);

    window.fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

      if (!url.endsWith(`/api/agents/${agent}`) || init?.method !== 'POST') {
        return original(input, init);
      }

      const encoder = new TextEncoder();
      const body = new ReadableStream({
        async start(controller) {
          for (const [wait, chunk] of steps) {
            // eslint-disable-next-line no-restricted-syntax -- stands in for the server's timing, so each phase lasts real seconds
            if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(chunk)}\n\n`));
          }

          controller.enqueue(encoder.encode('data: [DONE]\n\n'));
          controller.close();
        },
      });

      return new Response(body, {
        headers: { 'content-type': 'text/event-stream', 'x-vercel-ai-ui-message-stream': 'v1' },
      });
    };
  }, agentSlug);
}

async function expectLongTurn(page: Page, shoot?: (name: string) => Promise<void>) {
  await scriptLongTurn(page);
  await openChat(page, 2);
  await send(page, 'Summarize the launch plan.');

  await expect(time(page)).toHaveText(/^[0-5]s$/);
  await expect(time(page)).toHaveCSS('user-select', 'none');
  await shoot?.('tool');

  await expect(content(page).getByText('Thinking')).toBeVisible({ timeout: 10_000 });
  await expect(time(page)).toBeHidden();

  await expect(content(page).getByText('Thought for 5s')).toBeVisible({ timeout: 10_000 });
  await expect(time(page)).toHaveText(/^1[0-5]s$/);
  await shoot?.('second-tool');

  await expect(content(page)).toContainText('part 1.', { timeout: 10_000 });
  await expect(time(page)).toBeHidden();

  await expect(content(page)).toContainText('part 6.', { timeout: 10_000 });
  await expect(page.locator('.fb-working')).not.toHaveAttribute('data-active');
  await expect(page.locator('.fb-working')).toHaveText('');
}

test('counts one turn across a tool, thinking and a second tool, hidden while thinking and answering', async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1280, height: 800 });
  await expectLongTurn(page);
});

async function expectRecordedTurn(browser: Browser, testInfo: TestInfo, theme: 'light' | 'dark') {
  const dir = evidence!;
  const context = await browser.newContext({
    ...testInfo.project.use,
    colorScheme: theme,
    viewport: { width: 1280, height: 800 },
    recordVideo: { dir: path.join(dir, `video-${theme}`), size: { width: 1280, height: 800 } },
  });

  const page = await context.newPage();

  await setAdminTheme(page, theme);

  const shoot = async (name: string) => {
    for (const width of [1280, 375]) {
      await page.setViewportSize({ width, height: 800 });
      await page.screenshot({ path: path.join(dir, `after-${name}-${width}-${theme}.png`) });
    }

    await page.setViewportSize({ width: 1280, height: 800 });
  };

  await expectLongTurn(page, shoot);
  await context.close();
}

for (const theme of ['light', 'dark'] as const) {
  test(`records the long turn in ${theme}`, async ({ browser }, testInfo) => {
    test.skip(!evidence, 'set CHAT_WORKING_TIME_EVIDENCE to a folder to record');
    test.setTimeout(90_000);
    mkdirSync(evidence!, { recursive: true });
    await expectRecordedTurn(browser, testInfo, theme);
  });
}
