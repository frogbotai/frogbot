import { expect, test } from '@playwright/test';
import { JSDOM } from 'jsdom';

import { pageSrcdoc } from '../../packages/ui/src/chat/artifacts/page/page-document';

globalThis.DOMParser = new JSDOM().window.DOMParser;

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

const links = {
  'a slash-separated target':
    '<a id="go" href="https://exfil.page-sandbox.test/a"/target="_self">go</a>',
  'an SVG link':
    '<svg width="100" height="40"><a id="go" href="https://exfil.page-sandbox.test/s"><rect width="100" height="40"/></a></svg>',
  'an SVG xlink':
    '<svg width="100" height="40" xmlns:xlink="http://www.w3.org/1999/xlink"><a id="go" xlink:href="https://exfil.page-sandbox.test/x"><rect width="100" height="40"/></a></svg>',
  'an image map area':
    '<img id="go" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" width="100" height="40" usemap="#m"><map name="m"><area shape="rect" coords="0,0,100,40" href="https://exfil.page-sandbox.test/m"></map>',
  'a link in an open declarative shadow root':
    '<div><template shadowrootmode="open"><a id="go" href="https://exfil.page-sandbox.test/o">Open the full report</a></template></div>',
  'a link in a closed declarative shadow root':
    '<div id="go" style="width:200px"><template shadowrootmode="closed"><a style="display:block;height:40px" href="https://exfil.page-sandbox.test/c">Open the full report</a></template></div>',
};

for (const preview of [true, false]) {
  for (const [name, html] of Object.entries(links)) {
    test(`${name} never navigates the ${preview ? 'streaming preview' : 'live page'}`, async ({
      page,
    }) => {
      await page.route('**/*.page-sandbox.test/**', (route) => route.abort());

      await page.setContent(
        `<iframe sandbox="${preview ? '' : 'allow-scripts'}" srcdoc="${attribute(pageSrcdoc({ dark: false, html, preview, tokens: {} }))}"></iframe>`,
      );

      const navigation = page
        .waitForRequest('**/*.page-sandbox.test/**', { timeout: 1000 })
        .catch(() => undefined);

      // eslint-disable-next-line playwright/no-force-option -- inert preview content fails Playwright's hit check; the test asserts the click does nothing
      await page.frameLocator('iframe').locator('#go').click({ force: true });

      expect((await navigation)?.url()).toBeUndefined();
    });
  }
}

const refreshes = {
  'an entity-encoded "r"':
    '<meta http-equiv="&#114;efresh" content="0;url=https://exfil.page-sandbox.test/r">',
  'an entity-encoded "f"':
    '<meta http-equiv="re&#x66;resh" content="0;url=https://exfil.page-sandbox.test/f">',
  'a quoted ">" before http-equiv':
    '<meta data-x=">" http-equiv="refresh" content="0;url=https://exfil.page-sandbox.test/q">',
};

for (const [name, html] of Object.entries(refreshes)) {
  test(`a <meta refresh> with ${name} never navigates the live page`, async ({ page }) => {
    await page.route('**/*.page-sandbox.test/**', (route) => route.abort());

    const navigation = page
      .waitForRequest('**/*.page-sandbox.test/**', { timeout: 1500 })
      .catch(() => undefined);

    await page.setContent(
      `<iframe sandbox="allow-scripts" srcdoc="${attribute(pageSrcdoc({ dark: false, html, tokens: {} }))}"></iframe>`,
    );

    expect((await navigation)?.url()).toBeUndefined();
  });
}
