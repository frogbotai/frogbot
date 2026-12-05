import { runInThisContext } from 'node:vm';

import { describe, expect, it } from 'vitest';

import {
  PAGE_THEME_MESSAGE,
  PAGE_THEME_STYLE_ID,
  pageSrcdoc,
} from '../../../../packages/ui/src/chat/artifacts/page/page-document';

const AUTHOR_CSS = ':root{--muted:#64748b}.label{color:var(--muted)}';

describe("page theme tokens don't override the page's own", () => {
  it("puts the theme's tokens in a <style> before the page's styles", () => {
    const srcdoc = pageSrcdoc({
      dark: false,
      html: `<style>${AUTHOR_CSS}</style><p class="label">ARR</p>`,
      tokens: { muted: '#f5f6f9' },
    });

    const theme = srcdoc.indexOf(
      `<style id="${PAGE_THEME_STYLE_ID}">:root{color-scheme:light;--muted:#f5f6f9;}`,
    );

    const author = srcdoc.indexOf(AUTHOR_CSS);

    expect(theme).toBeGreaterThan(-1);
    expect(author).toBeGreaterThan(theme);
    expect(srcdoc).not.toMatch(/<html[^>]*style=/);
  });

  it('rewrites the theme <style> on a theme change instead of setting inline styles on <html>', () => {
    const srcdoc = pageSrcdoc({ dark: false, html: '<p>Hi</p>', tokens: { muted: '#f5f6f9' } });
    const reporter = new DOMParser()
      .parseFromString(srcdoc, 'text/html')
      .querySelector('head script')?.textContent;

    expect(reporter).toBeTruthy();

    const theme = document.createElement('style');

    theme.id = PAGE_THEME_STYLE_ID;
    theme.textContent = ':root{--muted:#f5f6f9;}';

    const author = document.createElement('style');

    author.textContent = AUTHOR_CSS;
    document.head.append(theme, author);

    runInThisContext(reporter!);

    window.dispatchEvent(
      new MessageEvent('message', {
        data: {
          type: PAGE_THEME_MESSAGE,
          dark: true,
          tokens: { muted: '#1e293b', background: '#000;}body{x:y', 'bad key}': 'red' },
        },
        source: window,
      }),
    );

    expect(document.documentElement.getAttribute('style')).toBeNull();
    expect(document.documentElement.style.getPropertyValue('--muted')).toBe('');
    expect(theme.textContent).toBe(
      ':root{color-scheme:dark;--muted:#1e293b;--background:#000bodyx:y;}',
    );
    expect(author.textContent).toBe(AUTHOR_CSS);

    theme.remove();
    author.remove();
  });
});
