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
  img: ['src', 'alt'],
  li: ['id'],
  p: ['id'],
  td: ['colspan', 'rowspan'],
  th: ['colspan', 'rowspan'],
};

const SAFE_HREF = /^(?:https?:|mailto:|#)/i;
const SAFE_IMAGE = /^data:image\/(?:png|jpe?g|gif|webp|bmp);base64,/i;

function allowed(tag: string, name: string, value: string): boolean {
  if (!ATTRIBUTES[tag]?.includes(name)) return false;
  if (name === 'href') return SAFE_HREF.test(value.trim());
  if (name === 'src') return SAFE_IMAGE.test(value.trim());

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

    if (tag === 'a' && /^https?:/i.test(child.getAttribute('href') ?? '')) {
      child.setAttribute('target', '_blank');
      child.setAttribute('rel', 'noopener noreferrer');
    }
  }
}

/** Keeps only document tags, safe links and inline raster images from converted Office HTML. */
export function sanitizeOfficeHtml(html: string): string {
  const document = new DOMParser().parseFromString(`<!doctype html><body>${html}`, 'text/html');

  clean(document.body);

  return document.body.innerHTML;
}
