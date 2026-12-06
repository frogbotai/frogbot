/** The message a page's reporter posts to its parent for an uncaught error. */
export const PAGE_ERROR_MESSAGE = 'frogbot-page-error';

/** The message the parent posts to a live page when the theme changes, so it restyles without reloading. */
export const PAGE_THEME_MESSAGE = 'frogbot-page-theme';

/** The message a live page's reporter posts when it has loaded and shows nothing. */
export const PAGE_BLANK_MESSAGE = 'frogbot-page-blank';

/** The message the parent posts to the streaming preview with the page so far, to swap in place. */
export const PAGE_PREVIEW_MESSAGE = 'frogbot-page-preview';

/** How long after `load` a live page is checked for anything visible. */
export const PAGE_BLANK_CHECK_MS = 1500;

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

/**
 * The id of the `<style>` that holds the theme's tokens in a page. It comes before the page's own
 * styles, so a page that defines `--muted` or `--background` itself keeps its values, and a theme
 * change rewrites this element instead of setting inline styles that would beat the page's.
 */
export const PAGE_THEME_STYLE_ID = 'frogbot-theme';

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

const REPORTER = `(function(){var n=0;function send(m){if(n>=${PAGE_ERROR_LIMIT})return;n++;parent.postMessage({type:'${PAGE_ERROR_MESSAGE}',message:String(m).slice(0,${PAGE_ERROR_CHARACTERS})},'*')}addEventListener('message',function(e){var d=e.data;if(e.source!==parent||!d||d.type!=='${PAGE_THEME_MESSAGE}'||!d.tokens)return;var t=document.getElementById('${PAGE_THEME_STYLE_ID}');if(!t)return;var c=':root{color-scheme:'+(d.dark?'dark':'light')+';';for(var k in d.tokens)if(/^[a-z0-9-]+$/.test(k))c+='--'+k+':'+String(d.tokens[k]).replace(/[;{}<>]/g,'')+';';t.textContent=c+'}'});addEventListener('error',function(e){send(e.message||'Error')});addEventListener('unhandledrejection',function(e){var r=e.reason;send(r&&r.message?r.message:String(r))});addEventListener('load',function(){setTimeout(function(){var b=document.body;if(!b)return;var t=(b.innerText||'').trim();if(t||b.querySelector('canvas,svg,img,video,picture,input,button,select,textarea,iframe,object,embed'))return;var all=b.querySelectorAll('*');for(var i=0;i<all.length;i++){var c=getComputedStyle(all[i]);if(c.backgroundImage!=='none'||(c.backgroundColor!=='rgba(0, 0, 0, 0)'&&c.backgroundColor!=='transparent'&&all[i].offsetWidth>0&&all[i].offsetHeight>0))return}parent.postMessage({type:'${PAGE_BLANK_MESSAGE}'},'*')},${PAGE_BLANK_CHECK_MS})});document.addEventListener('click',function(e){var p=e.composedPath();for(var i=0;i<p.length;i++){var a=p[i];if(a.localName==='a'||a.localName==='area'){var h=a.getAttribute('href')||a.getAttribute('xlink:href');if(h&&h.charAt(0)!=='#')e.preventDefault();return}}},true)})()`;

const PREVIEWER = `(function(){addEventListener('message',function(e){var d=e.data;if(e.source!==parent||!d||d.type!=='${PAGE_PREVIEW_MESSAGE}'||typeof d.html!=='string')return;var b=document.body;b.innerHTML=d.html;b.className=typeof d.bodyClass==='string'?d.bodyClass:'';if(typeof d.bodyStyle==='string')b.setAttribute('style',d.bodyStyle);else b.removeAttribute('style')})})()`;

function isTemplate(element: Element): element is HTMLTemplateElement {
  return element.localName === 'template';
}

function stripNavigation(root: ParentNode, preview: boolean) {
  for (const element of Array.from(root.querySelectorAll('meta, base, link, template, script'))) {
    if (isTemplate(element)) {
      if (element.hasAttribute('shadowrootmode')) element.setAttribute('shadowrootmode', 'open');

      stripNavigation(element.content, preview);
    } else if (
      element.localName === 'base' ||
      element.localName === 'link' ||
      (preview && element.localName === 'script') ||
      element.getAttribute('http-equiv')?.trim().toLowerCase() === 'refresh'
    ) {
      element.remove();
    }
  }

  if (!preview) return;

  for (const element of Array.from(root.querySelectorAll('*'))) {
    for (const { name } of Array.from(element.attributes)) {
      if (name.toLowerCase().startsWith('on')) element.removeAttribute(name);
    }
  }
}

function parsePage(html: string, preview: boolean): Document {
  const parsed = new DOMParser().parseFromString(html, 'text/html');

  stripNavigation(parsed, preview);

  return parsed;
}

/**
 * The page so far as the streaming preview shows it: its styles and body, with no scripts, no
 * inline event handlers and nothing that navigates, for the preview to swap in place.
 */
export function pagePreview(html: string): { bodyClass: string; bodyStyle?: string; html: string } {
  const parsed = parsePage(html, true);
  const styles = Array.from(parsed.head.querySelectorAll('style'))
    .map((style) => style.outerHTML)
    .join('');

  return {
    bodyClass: parsed.body.className,
    bodyStyle: parsed.body.getAttribute('style') ?? undefined,
    html: styles + parsed.body.innerHTML,
  };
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

/** A fresh nonce for one preview, so the preview's CSP admits only its own script. */
export function previewNonce(): string {
  const bytes = new Uint8Array(16);

  crypto.getRandomValues(bytes);

  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * The `srcdoc` for a page: a zero-network CSP first, so nothing after it can loosen it, then the
 * theme's tokens and a reporter, then the agent's HTML with refreshes, `<base>` and `<link>`
 * removed: no CSP directive governs resource hints such as `preconnect`, and WebKit honours them.
 * The reporter stops link clicks, takes theme updates from the parent, and says when the loaded
 * page shows nothing.
 *
 * The streaming `preview` is a shell instead: its CSP admits only a script with `nonce`, the
 * previewer, which swaps in each version of the page the parent posts (see `pagePreview`), so
 * the frame never reloads mid-stream, keeps its scroll, and never sees an agent script. Its body
 * is `inert`: nothing in it takes a click, focus or key.
 */
export function pageSrcdoc({
  dark,
  html,
  nonce,
  preview = false,
  tokens,
}: {
  dark: boolean;
  html: string;
  nonce?: string;
  preview?: boolean;
  tokens: Readonly<Record<string, string>>;
}): string {
  const roles = Object.entries(tokens)
    .map(([name, value]) => `--${name}:${escapeValue(value)};`)
    .join('');

  const sans = tokens['font-body'] ? 'var(--font-body)' : 'system-ui, sans-serif';
  const mono = tokens['fb-font-mono'] ? 'var(--fb-font-mono)' : 'ui-monospace, monospace';
  const theme = `:root{color-scheme:${dark ? 'dark' : 'light'};${roles}}`;
  const base = `:root{--font-sans:${sans};--font-mono:${mono}}body{margin:0;padding:16px;background:var(--background,Canvas);color:var(--foreground,CanvasText);font-family:var(--font-sans)}`;
  const head = [
    '<!doctype html><html><head><meta charset="utf-8">',
    `<meta http-equiv="Content-Security-Policy" content="${preview ? previewCsp(nonce ?? '') : PAGE_CSP}">`,
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<style id="${PAGE_THEME_STYLE_ID}">${theme}</style>`,
    `<style>${base}</style>`,
  ];

  if (preview) {
    const first = pagePreview(html);

    return [
      ...head,
      `<script nonce="${nonce ?? ''}">${PREVIEWER}</script>`,
      `</head><body inert class="${escapeAttribute(first.bodyClass)}"${first.bodyStyle ? ` style="${escapeAttribute(first.bodyStyle)}"` : ''}>`,
      first.html,
      '</body></html>',
    ].join('');
  }

  return [
    ...head,
    `<script>${REPORTER}</script>`,
    '</head><body>',
    parsePage(html, false).documentElement.outerHTML,
    '</body></html>',
  ].join('');
}

function previewCsp(nonce: string): string {
  return PAGE_CSP.replace("script-src 'unsafe-inline'", `script-src 'nonce-${nonce}'`);
}

function escapeAttribute(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}
