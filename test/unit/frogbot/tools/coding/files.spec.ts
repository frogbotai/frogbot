import { describe, expect, it } from 'vitest';

import { edit } from '../../../../../packages/frogbot/src/tools/coding/edit.js';
import {
  closestLines,
  findMatches,
  normalise,
} from '../../../../../packages/frogbot/src/tools/coding/match.js';
import { read } from '../../../../../packages/frogbot/src/tools/coding/read.js';
import { glob, grep } from '../../../../../packages/frogbot/src/tools/coding/search.js';
import { write } from '../../../../../packages/frogbot/src/tools/coding/write.js';

const i18n = {} as never;

function summary(tool: { summary?: unknown }, calls: unknown[]): string {
  return (tool.summary as (args: unknown) => string)({ calls, i18n, t: (key: string) => key });
}

describe('findMatches', () => {
  it('finds every exact match, not overlapping', () => {
    expect(findMatches('aaaa', 'aa')).toEqual([
      { start: 0, end: 2 },
      { start: 2, end: 4 },
    ]);
  });

  it('falls back to normalised quotes and dashes, keeping offsets', () => {
    const text = 'say “hi” – ok';

    expect(normalise(text)).toHaveLength(text.length);
    expect(findMatches(text, '"hi" - ok')).toEqual([{ start: 4, end: 13 }]);
  });

  it('falls back to whole lines ignoring trailing whitespace, and keeps a CRLF line end out of the match', () => {
    const text = 'a  \r\nb\t\r\nc\r\n';
    const [match] = findMatches(text, 'a\r\nb');

    expect(text.slice(match.start, match.end)).toBe('a  \r\nb\t');
  });

  it('finds nothing when no way matches', () => {
    expect(findMatches('alpha\nbeta\n', 'gamma')).toEqual([]);
  });
});

describe('closestLines', () => {
  it('names the window most like the search, numbered from 1', () => {
    const text = 'import x\nfunction add(a, b) {\n  return a + b;\n}\n';

    expect(closestLines(text, 'function add(a, c) {\n  return a + c;')).toBe(
      '2: function add(a, b) {\n3:   return a + b;',
    );
  });

  it('names nothing when no lines are close', () => {
    expect(closestLines('alpha\nbeta', 'zzzz qqqq')).toBeUndefined();
  });

  it('finds the closest lines of a long file in time that does not grow with the searched lines', () => {
    const line = (name: string, index: number) => `  const ${name}${index} = compute(${index});`;
    const text = Array.from({ length: 10_000 }, (_, index) => line('value', index)).join('\n');

    const find = (count: number) => {
      const wanted = Array.from({ length: count }, (_, index) => line('valve', index + 5_000));
      const started = performance.now();
      const near = closestLines(text, wanted.join('\n'));

      return { first: near?.split('\n')[0], took: performance.now() - started };
    };

    find(1);

    const one = find(1);
    const twenty = find(20);

    expect(twenty.first).toBe('5001:   const value5000 = compute(5000);');
    expect(twenty.took).toBeLessThan(one.took * 5 + 50);
  });
});

describe('summaries', () => {
  it('reads as a short line, counting files and searches', () => {
    expect(summary(read(), [{ input: { path: 'src/a.ts' } }])).toBe('read src/a.ts');
    expect(summary(read(), [{ input: { path: 'a' } }, { input: { path: 'b' } }])).toBe(
      'read 2 files',
    );
    expect(summary(edit(), [{ input: { path: 'a.ts' } }, { input: { path: 'a.ts' } }])).toBe(
      'edited a.ts',
    );
    expect(summary(edit(), [{ input: { path: 'a.ts' } }, { input: { path: 'b.ts' } }])).toBe(
      'edited 2 files',
    );
    expect(summary(write(), [{ input: { path: 'new.ts' } }])).toBe('wrote new.ts');
    expect(summary(grep(), [{ input: { pattern: 'TODO' } }])).toBe('searched for “TODO”');
    expect(summary(glob(), [{ input: { pattern: '*.ts' } }, { input: { pattern: 'x' } }])).toBe(
      'searched 2 times',
    );
  });
});
