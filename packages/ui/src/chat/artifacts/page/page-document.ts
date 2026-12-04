/** The message a page's reporter posts to its parent for an uncaught error. */
export const PAGE_ERROR_MESSAGE = 'frogbot-page-error';

/** The message the parent posts to a live page when the theme changes, so it restyles without reloading. */
export const PAGE_THEME_MESSAGE = 'frogbot-page-theme';

/** At most this many errors are reported from one page load. */
export const PAGE_ERROR_LIMIT = 10;

/** Each reported error is cut to this many characters, by the page and again by the parent. */
export const PAGE_ERROR_CHARACTERS = 500;

/**
 * No network: inline scripts and styles run, and images, fonts and media load only from data and
 * blob URLs. The directives `default-src` already covers are spelled out anyway, and `form-action`
 * and `base-uri`, which it doesn't cover, are closed too.
 */
export const PAGE_CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; frame-src 'none'; worker-src 'none'; form-action 'none'; base-uri 'none'";

/** The theme roles copied into a page, so it can use `var(--background)` and the rest. */
export const PAGE_TOKENS = [
  'background',
  'foreground',
  'card',
  'card-foreground',
  'popover',
  'popover-foreground',
  'primary',
  'primary-foreground',
  'secondary',
  'secondary-foreground',
  'muted',
  'muted-foreground',
  'accent',
  'accent-foreground',
  'brand',
  'destructive',
  'warning',
  'success',
  'info',
  'border',
  'input',
  'ring',
  'chart-1',
  'chart-2',
  'chart-3',
  'chart-4',
  'chart-5',
  'radius',
] as const;

const REPORTER = `(function(){var n=0;function send(m){if(n>=${PAGE_ERROR_LIMIT})return;n++;parent.postMessage({type:'${PAGE_ERROR_MESSAGE}',message:String(m).slice(0,${PAGE_ERROR_CHARACTERS})},'*')}addEventListener('message',function(e){var d=e.data;if(e.source!==parent||!d||d.type!=='${PAGE_THEME_MESSAGE}'||!d.tokens)return;var s=document.documentElement.style;s.colorScheme=d.dark?'dark':'light';for(var k in d.tokens)s.setProperty('--'+k,String(d.tokens[k]).replace(/[;{}<>]/g,''))});addEventListener('error',function(e){send(e.message||'Error')});addEventListener('unhandledrejection',function(e){var r=e.reason;send(r&&r.message?r.message:String(r))});document.addEventListener('click',function(e){var p=e.composedPath();for(var i=0;i<p.length;i++){var a=p[i];if(a.localName==='a'||a.localName==='area'){var h=a.getAttribute('href')||a.getAttribute('xlink:href');if(h&&h.charAt(0)!=='#')e.preventDefault();return}}},true)})()`;

function isTemplate(element: Element): element is HTMLTemplateElement {
  return element.localName === 'template';
}

function stripNavigation(root: ParentNode) {
  for (const element of Array.from(root.querySelectorAll('meta, base, link, template'))) {
    if (isTemplate(element)) {
      if (element.hasAttribute('shadowrootmode')) element.setAttribute('shadowrootmode', 'open');

      stripNavigation(element.content);
    } else if (
      element.localName === 'base' ||
      element.localName === 'link' ||
      element.getAttribute('http-equiv')?.trim().toLowerCase() === 'refresh'
    ) {
      element.remove();
    }
  }
}

function withoutNavigation(html: string): string {
  const parsed = new DOMParser().parseFromString(html, 'text/html');

  stripNavigation(parsed);

  return parsed.documentElement.outerHTML;
}

function escapeValue(value: string): string {
  return value.replace(/[<>]/g, '').replace(/[;{}]/g, '');
}

/** The theme roles' current values on `element`, by role name. */
export function readPageTokens(element: Element): Record<string, string> {
  const style = getComputedStyle(element);
  const tokens: Record<string, string> = {};

  for (const name of [...PAGE_TOKENS, 'font-body', 'fb-font-mono']) {
    const value = style.getPropertyValue(`--${name}`).trim();

    if (value) tokens[name] = value;
  }

  return tokens;
}

/**
 * The `srcdoc` for a page: a zero-network CSP first, so nothing after it can loosen it, then the
 * theme's tokens and an error reporter, then the agent's HTML with refreshes, `<base>` and `<link>`
 * removed: no CSP directive governs resource hints such as `preconnect`, and WebKit honours them.
 * The reporter stops link clicks and takes theme updates from the parent. The scriptless `preview` can't run it, so its body is `inert`:
 * nothing in it takes a click, focus or key.
 */
export function pageSrcdoc({
  dark,
  html,
  preview = false,
  tokens,
}: {
  dark: boolean;
  html: string;
  preview?: boolean;
  tokens: Readonly<Record<string, string>>;
}): string {
  const body = withoutNavigation(html);
  const roles = Object.entries(tokens)
    .map(([name, value]) => `--${name}:${escapeValue(value)};`)
    .join('');

  const sans = tokens['font-body'] ? 'var(--font-body)' : 'system-ui, sans-serif';
  const mono = tokens['fb-font-mono'] ? 'var(--fb-font-mono)' : 'ui-monospace, monospace';
  const style = `:root{color-scheme:${dark ? 'dark' : 'light'};${roles}--font-sans:${sans};--font-mono:${mono}}body{margin:0;padding:16px;background:var(--background,Canvas);color:var(--foreground,CanvasText);font-family:var(--font-sans)}`;

  return [
    '<!doctype html><html><head><meta charset="utf-8">',
    `<meta http-equiv="Content-Security-Policy" content="${PAGE_CSP}">`,
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<style>${style}</style>`,
    `<script>${REPORTER}</script>`,
    preview ? '</head><body inert>' : '</head><body>',
    body,
    '</body></html>',
  ].join('');
}
