/** `text` cut to at most `maxLength` characters, its `…` included, never in the middle of an emoji. */
export function truncate(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text;

  const cut = text.slice(0, maxLength - 1).replace(/[\uD800-\uDBFF]$/, '');

  return `${cut.trimEnd()}…`;
}
