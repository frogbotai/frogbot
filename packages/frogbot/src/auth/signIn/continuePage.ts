import type { SanitizedConfig } from 'payload';
import { parseCookies } from 'payload/shared';

import { escapeHTML, htmlPage, type PageLook } from '../../endpoints/htmlPage.js';
import type { FrogBotRequest } from '../../types/request.js';

const layout = `body { margin: 0; min-height: 100vh; display: grid; place-items: center; font: 16px/1.5 system-ui, sans-serif; }
p { margin: 0 0 0.5rem; }
a { color: inherit; }`;

const continueLayout = `${layout}
main { text-align: center; visibility: hidden; animation: fb-show 0s 1.5s forwards; }
@keyframes fb-show { to { visibility: visible; } }`;

const failureLayout = `${layout}
main { text-align: center; max-width: 32rem; padding: 0 1rem; }`;

/** The theme the admin opens in, resolved in Payload's order: config, then the theme cookie, then the system. */
export function adminTheme({
  config,
  headers,
}: {
  config: Pick<SanitizedConfig, 'admin' | 'cookiePrefix'>;
  headers: Headers;
}): 'light' | 'dark' | 'auto' {
  if (config.admin.theme === 'light' || config.admin.theme === 'dark') return config.admin.theme;
  const cookie = parseCookies(headers).get(`${config.cookiePrefix || 'payload'}-theme`);

  return cookie === 'light' || cookie === 'dark' ? cookie : 'auto';
}

/** The look for a page that continues to `returnTo`: the admin's when it opens the admin, the browser's otherwise. */
export function continueLook({
  config,
  collectionSlug,
  returnTo,
  headers,
}: {
  config: Pick<SanitizedConfig, 'admin' | 'cookiePrefix' | 'routes'>;
  collectionSlug: string;
  returnTo: string;
  headers: Headers;
}): PageLook {
  const admin = config.routes.admin.replace(/\/+$/, '');
  const opensAdmin =
    returnTo === (admin || '/') ||
    ['/', '?', '#'].some((next) => returnTo.startsWith(admin + next));

  return collectionSlug === config.admin.user && opensAdmin
    ? adminTheme({ config, headers })
    : 'plain';
}

const pageHeaders = (headers: Headers, csp: string) => {
  headers.set('content-type', 'text/html; charset=utf-8');
  headers.set('referrer-policy', 'strict-origin');
  headers.set('x-content-type-options', 'nosniff');
  headers.set('content-security-policy', csp);
};

/** The callback's answer: a page that continues to `returnTo` through a same-origin refresh, with nothing visible unless it takes over 1.5 seconds. */
export function continuePage({
  returnTo,
  look,
  lang,
  t,
  headers,
}: {
  returnTo: string;
  look: PageLook;
  lang: string;
  t: FrogBotRequest['t'];
  headers: Headers;
}): Response {
  const url = escapeHTML(returnTo);
  const loading = `${t('general:loading').replace(/[\s.…]+$/u, '')}…`;

  const { html, csp } = htmlPage({
    title: loading,
    body: `<p>${escapeHTML(loading)}</p><a href="${url}">${escapeHTML(t('general:next'))}</a>`,
    css: continueLayout,
    look,
    lang,
    meta: `<meta http-equiv="refresh" content="0;url=${url}">`,
  });

  pageHeaders(headers, csp);

  return new Response(html, { headers });
}

/** A failed sign-in's answer to a browser on a collection with no login page: the fixed message and a link back to the site, at the failure's status. */
export function failurePage({
  message,
  back,
  lang,
  status,
  headers,
}: {
  message: string;
  back: string;
  lang: string;
  status: number;
  headers: Headers;
}): Response {
  const { html, csp } = htmlPage({
    title: message,
    body: `<p>${escapeHTML(message)}</p><a href="/">${escapeHTML(back)}</a>`,
    css: failureLayout,
    look: 'plain',
    lang,
  });

  pageHeaders(headers, csp);

  return new Response(html, { status, headers });
}
