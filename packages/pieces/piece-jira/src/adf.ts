import MarkdownIt, { type Token } from 'markdown-it';
import { z } from 'zod';

type Mark =
  { type: 'strong' | 'em' | 'strike' | 'code' } | { type: 'link'; attrs: { href: string } };

export type AdfNode = {
  type: string;
  attrs?: Record<string, unknown>;
  content?: AdfNode[];
  marks?: Mark[];
  text?: string;
};

export type AdfDoc = { type: 'doc'; version: 1; content: AdfNode[] };

export const adfDoc = z
  .looseObject({
    type: z.literal('doc'),
    version: z.literal(1),
    content: z.array(z.looseObject({ type: z.string() })),
  })
  .meta({ description: 'An Atlassian Document Format (ADF) document.' });

export const richText = z
  .union([z.string(), adfDoc])
  .meta({ description: 'Markdown, or an Atlassian Document Format (ADF) document.' });

const containers: Record<string, string> = {
  paragraph: 'paragraph',
  heading: 'heading',
  blockquote: 'blockquote',
  bullet_list: 'bulletList',
  ordered_list: 'orderedList',
  list_item: 'listItem',
};

const marks: Record<string, 'strong' | 'em' | 'strike'> = {
  strong: 'strong',
  em: 'em',
  s: 'strike',
};

function safeHref(href: string) {
  return URL.canParse(href) && ['http:', 'https:', 'mailto:'].includes(new URL(href).protocol);
}

const parser = new MarkdownIt({ breaks: true }).disable([
  'table',
  'image',
  'reference',
  'entity',
  'lheading',
]);

parser.validateLink = safeHref;

function text(value: string, open: Mark[]): AdfNode {
  const applied = open.filter(
    (mark, index) =>
      open.findIndex(({ type }) => type === mark.type) === index &&
      (mark.type !== 'link' || mark.attrs.href),
  );

  return applied.length
    ? { type: 'text', text: value, marks: applied }
    : { type: 'text', text: value };
}

function inlineNodes(tokens: Token[]): AdfNode[] {
  const nodes: AdfNode[] = [];
  const open: Mark[] = [];

  for (const token of tokens) {
    if (token.nesting === -1) {
      open.pop();
    } else if (token.type === 'link_open') {
      open.push({ type: 'link', attrs: { href: token.attrGet('href')! } });
    } else if (token.nesting === 1) {
      open.push({ type: marks[token.type.replace('_open', '')] });
    } else if (token.type === 'softbreak' || token.type === 'hardbreak') {
      nodes.push({ type: 'hardBreak' });
    } else if (token.type === 'code_inline') {
      const link = open.filter((mark) => mark.type === 'link');

      nodes.push(text(token.content, [...link, { type: 'code' }]));
    } else if (token.content) {
      nodes.push(text(token.content, open));
    }
  }

  return nodes;
}

function codeBlock({ info, content }: Token): AdfNode {
  const language = info.trim().split(/\s+/)[0];
  const code = content.replace(/\n$/, '');

  return {
    type: 'codeBlock',
    ...(language ? { attrs: { language } } : {}),
    content: code ? [{ type: 'text', text: code }] : [],
  };
}

function container(token: Token): AdfNode & { content: AdfNode[] } {
  const type = containers[token.type.replace('_open', '')];

  if (type === 'heading') {
    return { type, attrs: { level: Number(token.tag.slice(1)) }, content: [] };
  }

  if (type === 'orderedList') {
    return { type, attrs: { order: Number(token.attrGet('start') ?? 1) }, content: [] };
  }

  return { type, content: [] };
}

/** Markdown to an ADF document. Syntax it doesn't know, such as tables, stays as text. */
export function markdownToAdf(markdown: string): AdfDoc {
  const doc: AdfDoc = { type: 'doc', version: 1, content: [] };
  const open: { type: string; content: AdfNode[] }[] = [doc];

  for (const token of parser.parse(markdown, {})) {
    const parent = open.at(-1)!;

    if (token.nesting === 1) {
      const node = container(token);

      parent.content.push(node);
      open.push(node);
    } else if (token.nesting === -1) {
      if (parent.type === 'listItem' && !parent.content.length) {
        parent.content.push({ type: 'paragraph', content: [] });
      }

      open.pop();
    } else if (token.type === 'inline') {
      parent.content.push(...inlineNodes(token.children ?? []));
    } else if (token.type === 'hr') {
      parent.content.push({ type: 'rule' });
    } else {
      parent.content.push(codeBlock(token));
    }
  }

  return doc;
}

function parseAdf(value: string): AdfDoc | undefined {
  try {
    return adfDoc.safeParse(JSON.parse(value)).data;
  } catch {
    return undefined;
  }
}

/** An ADF document as given, a JSON string of one, or markdown converted to one. */
export function toAdf(value: string | z.output<typeof adfDoc>): AdfDoc {
  if (typeof value !== 'string') return value;

  return (value.trimStart().startsWith('{') ? parseAdf(value) : undefined) ?? markdownToAdf(value);
}
