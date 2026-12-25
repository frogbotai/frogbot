import { isEmptyValue } from '../kind.js';

export function toValueList(value: unknown): unknown[] {
  return (Array.isArray(value) ? value : [value]).filter((item) => !isEmptyValue(item));
}
