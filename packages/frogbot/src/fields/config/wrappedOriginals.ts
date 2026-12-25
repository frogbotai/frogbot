const originals = new WeakMap<object, object>();

/** Records that `wrapped` calls `original`, so lookups keyed by the original still find it. */
export function rememberOriginal(wrapped: object, original: object): void {
  originals.set(wrapped, originals.get(original) ?? original);
}

/** The function `fn` wraps to attach `req.frogbot`, or `fn` itself when core didn't wrap it. */
export function originalOf<T>(fn: T): T {
  return typeof fn === 'function' ? ((originals.get(fn) as T | undefined) ?? fn) : fn;
}
