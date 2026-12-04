import { decodeHTML } from 'entities';
import { host, quoted } from 'frogbot/pieces';
import TurndownService from 'turndown';
import { z } from 'zod';

import { sendHttpRequest } from '../client.js';
import { defineAction } from '../define.js';

export const MAX_PAGE_BYTES = 5 * 1024 * 1024;
export const MAX_TIMEOUT_SECONDS = 120;
const DEFAULT_TIMEOUT_SECONDS = 30;
const HEAD_LENGTH = 64 * 1024;
const TITLE_LENGTH = 300;

const format = z.enum(['markdown', 'text', 'html']);

type Format = z.output<typeof format>;

const inputSchema = z.object({
  url: z.url().describe('The http or https URL to read.'),
  format: format.default('markdown').describe('How to return the page. Defaults to markdown.'),
  timeout: z
    .number()
    .positive()
    .max(MAX_TIMEOUT_SECONDS)
    .optional()
    .describe(
      `Seconds to wait, at most ${MAX_TIMEOUT_SECONDS}. Defaults to ${DEFAULT_TIMEOUT_SECONDS}.`,
    ),
});

const output = z.object({
  url: z.string(),
  status: z.number().int(),
  contentType: z.string(),
  content: z.string(),
  title: z.string().optional(),
  favicon: z.string().optional(),
});

const accept: Record<Format, string> = {
  markdown:
    'text/markdown;q=1.0, text/x-markdown;q=0.9, text/plain;q=0.8, text/html;q=0.7, */*;q=0.1',
  text: 'text/plain;q=1.0, text/markdown;q=0.9, text/html;q=0.8, */*;q=0.1',
  html: 'text/html;q=1.0, application/xhtml+xml;q=0.9, text/plain;q=0.8, text/markdown;q=0.7, */*;q=0.1',
};

const dropped = [
  'script',
  'style',
  'noscript',
  'iframe',
  'object',
  'embed',
  'svg',
  'template',
] as const;

function toMarkdown(html: string): string {
  const turndown = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced' });
  const removed = new Set<string>([...dropped, 'meta', 'link']);
  turndown.remove((node) => removed.has(node.nodeName.toLowerCase()));

  return turndown.turndown(html).trim();
}

function toText(html: string): string {
  return html
    .replace(new RegExp(`<(${dropped.join('|')})\\b[\\s\\S]*?</\\1\\s*>`, 'gi'), ' ')
    .replace(/<br\s*\/?>|<\/(p|div|li|h[1-6]|tr|section|article)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .trim();
}

function withoutComments(html: string): string {
  return html.replace(/<!--[\s\S]*?(?:-->|$)/g, '');
}

function attribute(tag: string, name: string): string | undefined {
  const match = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag);

  return match?.[1] ?? match?.[2] ?? match?.[3];
}

function iconRank(rel: string | undefined): number {
  const tokens = rel?.toLowerCase().split(/\s+/) ?? [];

  if (tokens.includes('icon')) return 0;

  return tokens.includes('apple-touch-icon') ? 1 : -1;
}

function pageFavicon(html: string, baseUrl: string): string | undefined {
  const icons = (withoutComments(html).match(/<link\b[^<>]*>/gi) ?? [])
    .map((tag) => ({ href: attribute(tag, 'href')?.trim(), rank: iconRank(attribute(tag, 'rel')) }))
    .filter(
      (icon): icon is { href: string; rank: number } => Boolean(icon.href) && icon.rank !== -1,
    )
    .sort((a, b) => a.rank - b.rank);

  for (const { href } of icons) {
    try {
      const url = new URL(href.replaceAll('&amp;', '&'), baseUrl);

      if (url.protocol === 'https:') return url.href;
    } catch {
      continue;
    }
  }

  return undefined;
}

function pageTitle(html: string): string | undefined {
  const head = withoutComments(html.slice(0, HEAD_LENGTH));
  const headEnd = head.search(/<\/head\s*>|<body\b/i);
  const scope = headEnd === -1 ? head : head.slice(0, headEnd);
  const open = /<title\b[^<>]*>/i.exec(scope);

  if (!open) return undefined;
  const start = open.index + open[0].length;
  const close = /<\/title/gi;
  close.lastIndex = start;
  const end = close.exec(scope)?.index;

  if (end === undefined) return undefined;
  const title = decodeHTML(scope.slice(start, end).replace(/<[^<>]*>/g, ''))
    .replace(/\s+/g, ' ')
    .trim();

  return Array.from(title).slice(0, TITLE_LENGTH).join('').trimEnd() || undefined;
}

async function readCapped(response: Response, url: string): Promise<string> {
  const tooLarge = () =>
    new Error(`Refused to read ${url}: the page is larger than ${MAX_PAGE_BYTES} bytes.`);

  if (Number(response.headers.get('content-length')) > MAX_PAGE_BYTES) {
    await response.body?.cancel().catch(() => undefined);
    throw tooLarge();
  }

  if (!response.body) return '';
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let total = 0;
  let text = '';

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_PAGE_BYTES) {
      await reader.cancel().catch(() => undefined);
      throw tooLarge();
    }

    text += decoder.decode(value, { stream: true });
  }

  return text + decoder.decode();
}

export const fetchPage = defineAction({
  slug: 'fetchPage',
  label: 'Fetch page',
  summary: ({ calls }) =>
    calls.length === 1
      ? quoted(host(calls[0].input.url), (site) => `read a page on ${site}`, 'read a page')
      : `read ${calls.length} pages`,
  description:
    'Read a web page and return its content as markdown (default), plain text or HTML. Use it to read a URL found by search or given by the user.',
  input: inputSchema,
  output,
  annotations: { readOnlyHint: true, openWorldHint: true },
  component: '@frogbotai/ui/chat#FetchPageToolRender',
  async run({ input, options }) {
    const response = await sendHttpRequest({
      url: new URL(input.url),
      allowPrivateNetwork: options.allowPrivateNetwork,
      init: {
        method: 'GET',
        headers: { accept: accept[input.format], 'user-agent': 'FrogBot (+https://frogbot.ai)' },
        signal: AbortSignal.timeout((input.timeout ?? DEFAULT_TIMEOUT_SECONDS) * 1000),
      },
    });

    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      throw new Error(
        `Fetching ${input.url} failed with ${response.status} ${response.statusText}`.trim(),
      );
    }

    const contentType = response.headers.get('content-type') ?? '';
    const finalUrl = response.url || input.url;
    if (
      !/^(text\/|application\/(xhtml\+xml|json|xml|.*\+json|.*\+xml))/i.test(contentType) &&
      contentType
    ) {
      await response.body?.cancel().catch(() => undefined);
      throw new Error(
        `Refused to read ${input.url}: its content type is ${contentType}, not text. Use sendRequest with responseIsBinary for files.`,
      );
    }

    const body = await readCapped(response, input.url);
    const isHtml = /html/i.test(contentType) || (!contentType && /^\s*</.test(body));
    const content =
      !isHtml || input.format === 'html'
        ? body
        : input.format === 'markdown'
          ? toMarkdown(body)
          : toText(body);

    const favicon = isHtml ? pageFavicon(body, finalUrl) : undefined;
    const title = isHtml ? pageTitle(body) : undefined;

    return {
      url: finalUrl,
      status: response.status,
      contentType,
      content,
      ...(title ? { title } : {}),
      ...(favicon ? { favicon } : {}),
    };
  },
});
