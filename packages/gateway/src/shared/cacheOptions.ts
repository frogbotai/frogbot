import type { CacheControl } from './types.js';

/** A block's `cache_control` mark as provider options, for the provider hooks to translate. */
export function cacheOptions(cacheControl: CacheControl | null | undefined) {
  return cacheControl ? { unknown: { cache_control: cacheControl } } : undefined;
}
