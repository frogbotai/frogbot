'use client';

import type { LinkListItem } from './link-list.js';
import { toolCard } from './tool-card.js';
import type { ToolPartValue } from './tool-registry.js';

const SNIPPET_LENGTH = 300;

type Fields = Record<string, unknown>;

const isRecord = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const text = (value: unknown) =>
  typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;

const NAMED: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

function plain(html: string | undefined) {
  return html
    ?.replace(/<[^>]*>/g, '')
    .replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (entity, code: string) => {
      if (code[0] !== '#') return NAMED[code.toLowerCase()] ?? entity;
      const point =
        code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : Number(code.slice(1));

      return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : entity;
    });
}

function hostOf(url: string | undefined) {
  if (!url) return undefined;
  try {
    return new URL(url).hostname.replace(/^www\./, '') || undefined;
  } catch {
    return undefined;
  }
}

function note(part: ToolPartValue, empty: boolean) {
  const message =
    part.state === 'output-error'
      ? part.errorText
      : part.state === 'output-denied'
        ? part.approval.reason || 'Denied'
        : empty
          ? 'No results.'
          : undefined;

  return message === undefined ? undefined : <p className="fb-web-card__note">{message}</p>;
}

function braveRow(result: Fields): LinkListItem | undefined {
  const url = text(result.url);
  if (!url) return undefined;
  const meta = isRecord(result.meta_url) ? result.meta_url : {};

  return {
    url,
    title: plain(text(result.title)),
    snippet: plain(text(result.description)),
    favicon: text(meta.favicon),
  };
}

function exaRow(result: Fields): LinkListItem | undefined {
  const url = text(result.url);
  if (!url) return undefined;

  return {
    url,
    title: text(result.title) ?? url,
    snippet: text(result.text),
    favicon: text(result.favicon),
  };
}

function searchResults(output: unknown): { query?: string; rows: LinkListItem[] } {
  if (Array.isArray(output)) {
    return { rows: output.filter(isRecord).flatMap((result) => exaRow(result) ?? []) };
  }

  if (!isRecord(output)) return { rows: [] };
  const web = isRecord(output.web) ? output.web : {};
  const results = Array.isArray(web.results) ? web.results : [];

  return {
    query: isRecord(output.query) ? text(output.query.original) : undefined,
    rows: results.filter(isRecord).flatMap((result) => braveRow(result) ?? []),
  };
}

const running = (part: ToolPartValue) =>
  part.state !== 'output-available' &&
  part.state !== 'output-error' &&
  part.state !== 'output-denied';

function describeSearch(part: ToolPartValue) {
  const input = isRecord(part.input) ? part.input : {};
  const done = part.state === 'output-available';
  const { query, rows } = done ? searchResults(part.output) : { query: undefined, rows: [] };
  const count = done ? `${rows.length} ${rows.length === 1 ? 'result' : 'results'}` : undefined;

  return {
    icon: 'web' as const,
    title: done ? 'Searched the web' : running(part) ? 'Searching the web' : 'Search the web',
    subtitle: [query ?? text(input.query), count].filter(Boolean).join(' · '),
    links: rows,
    body: note(part, done && rows.length === 0),
  };
}

function snippet(content: string | undefined) {
  const flat = content?.replace(/\s+/g, ' ').trim();
  if (!flat) return undefined;

  return flat.length > SNIPPET_LENGTH ? `${flat.slice(0, SNIPPET_LENGTH).trimEnd()}…` : flat;
}

function describeFetch(part: ToolPartValue) {
  const input = isRecord(part.input) ? part.input : {};
  const done = part.state === 'output-available';
  const output = done && isRecord(part.output) ? part.output : {};
  const url = text(output.url) ?? text(input.url);
  const host = hostOf(url) ?? url ?? 'the page';
  const title = text(output.title);
  const favicon = text(output.favicon);

  return {
    icon: 'web' as const,
    title: title ?? `${running(part) ? 'Reading' : 'Read'} ${host}`,
    subtitle: title ? host : undefined,
    links: done && url ? [{ url, title, snippet: snippet(text(output.content)), favicon }] : [],
    body: note(part, false),
  };
}

/**
 * The card for a web search call: the query and result count, then the pages found as links with
 * their own icons. Reads Brave Search's response and Exa's result list.
 */
export const WebSearchToolRender = toolCard('web-search', describeSearch).render;

/** The card for a page read: the page's title and host, then a link with its icon and opening text. */
export const FetchPageToolRender = toolCard('fetch-page', describeFetch).render;
