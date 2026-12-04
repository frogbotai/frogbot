import { expect, test } from '@playwright/test';

import { pageSrcdoc } from '../../packages/ui/src/chat/artifacts/page/page-document';

const html = `<img src="https://img.page-sandbox.test/x.png"><script>
fetch('https://api.page-sandbox.test/x').then(
  () => parent.postMessage({ probe: 'fetched' }, '*'),
  () => parent.postMessage({ probe: 'blocked' }, '*'),
);
setTimeout(() => { throw new Error('boom'); }, 20);
</script>`;

function attribute(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
}

test('a page artifact has no network and reports its errors', async ({ page }) => {
  const reached: string[] = [];
  const blocked: string[] = [];

  await page.route('**/*.page-sandbox.test/**', (route) => {
    reached.push(route.request().url());

    return route.abort();
  });

  page.on('requestfailed', (request) => {
    if (request.failure()?.errorText === 'csp') blocked.push(request.url());
  });

  await page.setContent(
    `<script>window.received = []; addEventListener('message', (event) => received.push(event.data));</script>` +
      `<iframe sandbox="allow-scripts" srcdoc="${attribute(pageSrcdoc({ dark: false, html, tokens: {} }))}"></iframe>`,
  );

  await expect
    .poll(() => page.evaluate(() => (window as Window & { received?: unknown[] }).received))
    .toEqual(
      expect.arrayContaining([
        { probe: 'blocked' },
        { type: 'frogbot-page-error', message: expect.stringContaining('boom') },
      ]),
    );

  expect(reached).toEqual([]);
  expect(blocked).toEqual(['https://img.page-sandbox.test/x.png']);
});

test('a link in the streaming preview never navigates the frame', async ({ page }) => {
  const reached: string[] = [];

  await page.route('**/*.page-sandbox.test/**', (route) => {
    reached.push(route.request().url());

    return route.abort();
  });

  const preview = pageSrcdoc({
    dark: false,
    html: '<a id="go" href="https://exfil.page-sandbox.test/preview" target="_self">go</a>',
    preview: true,
    tokens: {},
  });

  await page.setContent(`<iframe sandbox="" srcdoc="${attribute(preview)}"></iframe>`);

  const navigation = page
    .waitForRequest('**/*.page-sandbox.test/**', { timeout: 1000 })
    .catch(() => undefined);

  await page.frameLocator('iframe').locator('#go').click();

  expect(await navigation).toBeUndefined();
  expect(reached).toEqual([]);
});
