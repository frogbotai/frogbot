import type { BoardRow } from './BoardDocumentCard.js';

/** One column's paging: the last page loaded, whether more remain, and its load error. */
export type BoardColumnPaging = { error?: Error; hasMore: boolean; page: number };

/** One page of a column's cards. */
export type ColumnPage = { docs: BoardRow[]; hasNextPage: boolean };

/** What a column's request came to: its page, or why it failed. */
export type ColumnResult = { error: Error; key: string } | { key: string; result: ColumnPage };

/** A column's request as a result, so one column failing never rejects the others. */
export function settleColumn(key: string, request: Promise<ColumnPage>): Promise<ColumnResult> {
  return request.then(
    (result) => ({ key, result }),
    (error: unknown) => ({
      error: error instanceof Error ? error : new Error(String(error)),
      key,
    }),
  );
}

/** Whether a column's request was called off, such as by a new search, so its result says nothing. */
export const isAborted = (item: ColumnResult): boolean =>
  'error' in item && item.error instanceof DOMException && item.error.name === 'AbortError';

/** A column's paging after one request for its first `page` pages. */
export const toPaging = (item: ColumnResult, page = 1): BoardColumnPaging =>
  'error' in item
    ? { error: item.error, hasMore: false, page: 1 }
    : { hasMore: item.result.hasNextPage, page };

/** The columns answered once the first cards are in, or every column when none has a card. */
export function untilFirstCards(requests: Promise<ColumnResult>[]): Promise<ColumnResult[]> {
  const answered: ColumnResult[] = [];

  return new Promise((resolve) => {
    requests.forEach(
      (request) =>
        void request.then((item) => {
          answered.push(item);

          if (
            ('result' in item && item.result.docs.length > 0) ||
            answered.length === requests.length
          ) {
            resolve([...answered]);
          }
        }),
    );
  });
}
