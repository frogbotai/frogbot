import { describe, expect, it } from 'vitest';

import { sortKeys } from '../../../../../packages/frogbot/src/chat/modelInput/sortKeys.js';

describe('sortKeys', () => {
  it('orders keys at every depth as Postgres jsonb does, and leaves the input alone', () => {
    const value = {
      collection: 1,
      where: { zz: 1, a: [{ to: 1, by: 2 }, 'x'] },
      limit: 2,
      10: 3,
      9: 4,
    };

    const before = JSON.stringify(value);

    expect(JSON.stringify(sortKeys(value))).toBe(
      '{"9":4,"10":3,"limit":2,"where":{"a":[{"by":2,"to":1},"x"],"zz":1},"collection":1}',
    );
    expect(JSON.stringify(value)).toBe(before);
  });

  it('keeps array order, dates, class instances and undefined', () => {
    class Point {
      y = 1;
      x = 2;
    }

    const at = new Date(0);
    const point = new Point();
    const sorted = sortKeys({ list: [3, 1, 2], point, at, gone: undefined });

    expect(sorted).toEqual({ at, gone: undefined, list: [3, 1, 2], point });
    expect(sorted.at).toBe(at);
    expect(sorted.point).toBe(point);
  });

  it('keeps a `__proto__` key as data', () => {
    const json = '{"b":1,"__proto__":{"admin":true}}';

    expect(JSON.stringify(sortKeys(JSON.parse(json) as object))).toBe(json);
  });

  it.each([null, undefined, 'text', 7, true])('returns %s as it is', (value) => {
    expect(sortKeys(value)).toBe(value);
  });
});
