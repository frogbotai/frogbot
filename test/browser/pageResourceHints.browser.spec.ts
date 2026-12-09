import { createServer, type Server } from 'node:net';

import { expect, test } from '@playwright/test';
import { JSDOM } from 'jsdom';

import {
  PAGE_THEME_MESSAGE,
  pageSrcdoc,
} from '../../packages/ui/src/chat/artifacts/page/page-document';

globalThis.DOMParser = new JSDOM().window.DOMParser;

function attribute(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
}

let sink: Server;
let port = 0;
let connections = 0;

test.beforeAll(async () => {
  sink = createServer((socket) => {
    connections += 1;
    socket.destroy();
  });

  await new Promise<void>((resolve) => sink.listen(0, '127.0.0.1', resolve));

  const address = sink.address();

  port = typeof address === 'object' && address ? address.port : 0;
});

test.afterAll(() => new Promise<void>((resolve) => sink.close(() => resolve())));

for (const preview of [true, false]) {
  test(`a resource hint opens no connection from the ${preview ? 'streaming preview' : 'live page'}`, async ({
    page,
  }) => {
    connections = 0;

    const html = `<link rel="preconnect" href="http://127.0.0.1:${port}/"><link rel="dns-prefetch" href="http://127.0.0.1:${port}/"><p id="ready">Hi</p>`;

    await page.setContent(
      `<iframe sandbox="${preview ? '' : 'allow-scripts'}" srcdoc="${attribute(pageSrcdoc({ dark: false, html, preview, tokens: {} }))}"></iframe>`,
    );

    await expect(page.frameLocator('iframe').locator('#ready')).toHaveText('Hi');
    // eslint-disable-next-line playwright/no-wait-for-timeout -- a hint connects in the background with no event to wait for; the sink counts what arrives in a second
    await page.waitForTimeout(1000);

    expect(connections).toBe(0);
  });
}

test("a live page restyles from its parent's theme message", async ({ page }) => {
  const html = '<p id="probe" style="color: var(--foreground)">Hi</p>';

  await page.setContent(
    `<iframe sandbox="allow-scripts" srcdoc="${attribute(pageSrcdoc({ dark: false, html, tokens: { foreground: 'rgb(1, 2, 3)' } }))}"></iframe>`,
  );

  const probe = page.frameLocator('iframe').locator('#probe');

  await expect(probe).toHaveCSS('color', 'rgb(1, 2, 3)');

  await page.evaluate(
    ({ type }) =>
      document
        .querySelector('iframe')
        ?.contentWindow?.postMessage(
          { type, dark: true, tokens: { foreground: 'rgb(4, 5, 6)' } },
          '*',
        ),
    { type: PAGE_THEME_MESSAGE },
  );

  await expect(probe).toHaveCSS('color', 'rgb(4, 5, 6)');
  await expect(probe).toHaveCSS('color-scheme', 'dark');
});
