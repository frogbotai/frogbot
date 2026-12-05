const TAGS = new Set([
  'a',
  'b',
  'blockquote',
  'br',
  'code',
  'em',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'i',
  'img',
  'li',
  'ol',
  'p',
  'pre',
  's',
  'span',
  'strong',
  'sub',
  'sup',
  'table',
  'tbody',
  'td',
  'th',
  'thead',
  'tr',
  'u',
  'ul',
]);

const DROPPED = new Set([
  'script',
  'style',
  'iframe',
  'object',
  'embed',
  'template',
  'svg',
  'math',
]);

const ATTRIBUTES: Record<string, readonly string[]> = {
  a: ['href', 'id'],
  blockquote: ['class'],
  h1: ['class'],
  img: ['src', 'alt'],
  li: ['id'],
  p: ['class', 'id'],
  td: ['colspan', 'rowspan'],
  th: ['colspan', 'rowspan'],
};

/** The classes the Word style map writes, which `office.css` styles; any other class is dropped. */
const CLASSES = new Set([
  'docx-align-center',
  'docx-align-justify',
  'docx-align-right',
  'docx-caption',
  'docx-intense',
  'docx-subtitle',
  'docx-tight',
  'docx-title',
]);

const SPAN = /^[1-9]\d{0,2}$/;

const SAFE_HREF = /^(?:https?:|mailto:|#)/i;
const SAFE_IMAGE = /^data:image\/(?:png|jpe?g|gif|webp|bmp);base64,/i;

function allowed(tag: string, name: string, value: string): boolean {
  if (!ATTRIBUTES[tag]?.includes(name)) return false;
  if (name === 'href') return SAFE_HREF.test(value.trim());
  if (name === 'src') return SAFE_IMAGE.test(value.trim());
  if (name === 'class') return value.split(/\s+/).every((token) => CLASSES.has(token));
  if (name === 'colspan' || name === 'rowspan') return SPAN.test(value.trim());

  return true;
}

function clean(parent: Element) {
  for (const child of Array.from(parent.children)) {
    const tag = child.tagName.toLowerCase();

    if (DROPPED.has(tag)) {
      child.remove();

      continue;
    }

    clean(child);

    if (!TAGS.has(tag)) {
      child.replaceWith(...Array.from(child.childNodes));

      continue;
    }

    for (const { name, value } of Array.from(child.attributes)) {
      if (!allowed(tag, name.toLowerCase(), value)) child.removeAttribute(name);
    }

    if (tag === 'a') child.setAttribute('class', 'docx-link');

    if (tag === 'a' && /^https?:/i.test(child.getAttribute('href') ?? '')) {
      child.setAttribute('target', '_blank');
      child.setAttribute('rel', 'noopener noreferrer');
    }
  }
}

/**
 * Keeps only document tags, safe links, inline raster images, table spans and the Word style
 * map's own classes from converted Office HTML, and puts each table in a box that scrolls
 * sideways, so a wide table never widens the page.
 */
export function sanitizeOfficeHtml(html: string): string {
  const document = new DOMParser().parseFromString(`<!doctype html><body>${html}`, 'text/html');

  clean(document.body);

  for (const table of Array.from(document.body.querySelectorAll('table'))) {
    const box = document.createElement('div');

    box.className = 'docx-table';
    table.replaceWith(box);
    box.append(table);
  }

  return document.body.innerHTML;
}
