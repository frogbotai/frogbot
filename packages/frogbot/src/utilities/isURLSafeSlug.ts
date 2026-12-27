/** Whether `value` can be one part of a URL path as it is, with nothing to encode. */
export function isURLSafeSlug(value: unknown): value is string {
  return typeof value === 'string' && value !== '' && encodeURIComponent(value) === value;
}
