import { isRecord } from './isRecord.js';

/** Merges plain objects key by key; `over` wins, arrays are replaced and an `undefined` value is ignored. */
export function deepMerge(under: unknown, over: unknown): unknown {
  if (!isRecord(under) || !isRecord(over)) return over === undefined ? under : over;

  return Object.fromEntries(
    [...new Set([...Object.keys(under), ...Object.keys(over)])].map((key) => [
      key,
      deepMerge(under[key], over[key]),
    ]),
  );
}
