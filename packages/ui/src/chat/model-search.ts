const compact = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

/** Whether `query` matches one of a model's names or ids, ignoring case, spaces and punctuation. A blank query matches. */
export function matchesModelSearch(query: string, values: readonly string[]): boolean {
  const typed = compact(query);

  return values.some((value) => compact(value).includes(typed));
}
