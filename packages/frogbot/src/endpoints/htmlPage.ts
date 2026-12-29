import { createHash } from 'node:crypto';

import { rtlLanguages } from '@payloadcms/translations';

/** The design system's `background` and `foreground` in each theme. A unit test keeps them equal. */
export const PAGE_COLORS = {
  light: { bg: '#ffffff', text: '#090e1b' },
  dark: { bg: '#090e1b', text: '#e6e9ef' },
} as const;

/** The content policy of an answer that loads nothing. */
export const LOAD_NOTHING_POLICY = "default-src 'none'; base-uri 'none'; frame-ancestors 'none'";

/** How a page is coloured: one admin theme, the admin theme the system asks for, or the browser's own colours. */
export type PageLook = 'light' | 'dark' | 'auto' | 'plain';

const colors = (theme: keyof typeof PAGE_COLORS) =>
  `html { color-scheme: ${theme}; background: ${PAGE_COLORS[theme].bg}; color: ${PAGE_COLORS[theme].text}; }`;

const looks: Record<PageLook, string> = {
  light: colors('light'),
  dark: colors('dark'),
  auto: `${colors('light')}\n@media (prefers-color-scheme: dark) { ${colors('dark')} }`,
  plain: 'html { color-scheme: light dark; }',
};

export const escapeHTML = (value: string): string =>
  value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

/** A small page the server writes itself, with the policy that lets it load nothing but its own style. `body` and `meta` are HTML. */
export function htmlPage({
  title,
  body,
  css,
  look,
  lang = 'en',
  meta = '',
}: {
  title: string;
  body: string;
  css: string;
  look: PageLook;
  lang?: string;
  meta?: string;
}): { html: string; csp: string } {
  const style = `${looks[look]}\n${css}`;
  const hash = createHash('sha256').update(style).digest('base64');
  const dir = (rtlLanguages as readonly string[]).includes(lang) ? 'rtl' : 'ltr';

  return {
    html: `<!doctype html><html lang="${escapeHTML(lang)}" dir="${dir}"><head><meta charset="utf-8">${meta}<meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHTML(title)}</title><style>${style}</style></head><body><main>${body}</main></body></html>`,
    csp: `${LOAD_NOTHING_POLICY}; style-src 'sha256-${hash}'`,
  };
}
