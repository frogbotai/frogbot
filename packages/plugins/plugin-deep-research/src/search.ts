/** One web search result, whatever piece returned it. */
export type SearchResult = { url: string; title: string; text: string };

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function string(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function items(output: unknown): unknown[] {
  if (Array.isArray(output)) return output;
  const body = record(output);
  const results = body?.results ?? record(body?.web)?.results;

  return Array.isArray(results) ? results : [];
}

/**
 * Reads results from a search piece's output: Exa's `search` returns `[{ url, title, text }]` and Brave's
 * `searchWeb` returns `{ web: { results: [{ url, title, description, extra_snippets }] } }`.
 */
export function searchResults(output: unknown): SearchResult[] {
  return items(output).flatMap((item) => {
    const entry = record(item);
    const url = string(entry?.url);
    if (!entry || !/^https?:\/\//i.test(url)) return [];
    const snippets = Array.isArray(entry.extra_snippets) ? entry.extra_snippets.map(string) : [];
    const text = [string(entry.text), string(entry.description), string(entry.snippet), ...snippets]
      .filter(Boolean)
      .join('\n');

    return [{ url, title: string(entry.title) || url, text }];
  });
}
