import path from 'node:path';

import { expect, type Locator, type Page, type Request, test } from '@playwright/test';

import { idp, samlEmail } from './fixtures/saml/shared';

const acsPath = `/api/users/saml/${idp.slug}/acs`;
const finishPath = `/api/users/saml/${idp.slug}/finish`;
const flowCookie = /(?:^|;\s*)frogbot-saml-[\w-]{43}=/;

const button = (page: Page) => page.getByRole('link', { name: `Continue with ${idp.label}` });

const pathOf = (request: Request) => new URL(request.url()).pathname;

async function waitForHydrated(locator: Locator) {
  await expect
    .poll(() =>
      locator.evaluate((element) =>
        Object.keys(element).some((key) => key.startsWith('__reactProps$')),
      ),
    )
    .toBe(true);
}

const signedInEmail = (page: Page) =>
  page.evaluate(async () => {
    const { user } = (await (await fetch('/api/users/me')).json()) as {
      user: { email?: string } | null;
    };

    return user?.email ?? null;
  });

async function startAtIdP(page: Page) {
  await page.goto('/login');
  await waitForHydrated(button(page));
  await button(page).click();

  await page.waitForURL(
    (url) => url.hostname === '127.0.0.1' && url.pathname === '/api/browser-idp/sso',
  );

  await page.getByLabel('Email').fill(samlEmail);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('button', { name: 'Continue to the app' })).toBeVisible();
}

test.describe.configure({ mode: 'serial' });

test('the login page offers only SAML, and its button signs the person in', async ({
  page,
  baseURL,
}, testInfo) => {
  await page.goto('/');
  await page.waitForURL((url) => url.pathname === '/login');

  await expect(button(page)).toBeVisible();
  await expect(page.locator('input[name="password"]')).toHaveCount(0);

  const shot = path.join(testInfo.project.outputDir, 'saml', 'login.png');
  await page.screenshot({ path: shot, fullPage: true });
  await testInfo.attach('login', { path: shot, contentType: 'image/png' });

  await startAtIdP(page);

  const cookies = await page.context().cookies(baseURL);

  expect(
    cookies.filter(({ name }) => name.startsWith('frogbot-saml-')).map(({ sameSite }) => sameSite),
    'the start link left one Lax flow cookie on the app site',
  ).toEqual(['Lax']);

  const acs = page.waitForRequest((request) => pathOf(request) === acsPath);
  const finish = page.waitForRequest((request) => pathOf(request) === finishPath);

  await page.getByRole('button', { name: 'Continue to the app' }).click();
  await page.waitForURL((url) => url.pathname === '/');
  await expect(page.locator('.fb-nav-shell')).toBeVisible();

  const acsRequest = await acs;
  const finishRequest = await finish;

  expect(acsRequest.method()).toBe('POST');
  expect(
    (await acsRequest.allHeaders()).cookie ?? '',
    'the cross-site POST from the IdP carries no Lax flow cookie',
  ).not.toMatch(flowCookie);

  expect(finishRequest.method()).toBe('GET');
  expect(finishRequest.redirectedFrom()?.url()).toBe(acsRequest.url());
  expect(
    (await finishRequest.allHeaders()).cookie ?? '',
    'the same-site GET after the 303 carries it',
  ).toMatch(flowCookie);

  expect(await signedInEmail(page)).toBe(samlEmail);

  const left = await page.context().cookies(baseURL);

  expect(
    left.filter(({ name }) => name.startsWith('frogbot-saml-')),
    'the finish link cleared the flow cookie',
  ).toEqual([]);
});

test('a finish link opened in another browser is refused, and is then used up', async ({
  page,
  browser,
  baseURL,
}) => {
  await startAtIdP(page);

  let finishURL = '';

  await page.route(`**${acsPath}`, async (route) => {
    const response = await route.fetch({ maxRedirects: 0 });

    expect(response.status()).toBe(303);
    finishURL = new URL(response.headers().location ?? '', baseURL).href;

    await route.fulfill({ status: 200, contentType: 'text/plain', body: 'Held by the test' });
  });

  await page.getByRole('button', { name: 'Continue to the app' }).click();
  await expect(page.getByText('Held by the test')).toBeVisible();
  expect(new URL(finishURL).pathname).toBe(finishPath);

  const other = await browser.newContext({ baseURL });
  const otherPage = await other.newPage();

  await otherPage.goto(finishURL);

  await otherPage.waitForURL(
    (url) => url.pathname === '/login' && url.searchParams.get('error') === 'failed',
  );

  expect(await signedInEmail(otherPage), 'no cookie, no session').toBeNull();
  await other.close();

  await page.unrouteAll();
  await page.goto(finishURL);

  await page.waitForURL(
    (url) => url.pathname === '/login' && url.searchParams.get('error') === 'failed',
  );

  expect(await signedInEmail(page), 'the refused link was consumed').toBeNull();
});
