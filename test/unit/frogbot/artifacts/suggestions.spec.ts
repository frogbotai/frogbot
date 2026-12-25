import { describe, expect, it } from 'vitest';

import {
  anchorAt,
  applySuggestion,
  diffText,
  followSuggestions,
  locateSuggestion,
  matchRanges,
  touchedSuggestion,
} from '../../../../packages/frogbot/src/artifacts/suggestions.js';
import type { ArtifactSuggestion } from '../../../../packages/frogbot/src/artifacts/types.js';

function apply(content: string, changes: { start: number; end: number; change: string }[]) {
  return [...changes]
    .sort((a, b) => b.start - a.start)
    .reduce(
      (text, { start, end, change }) => text.slice(0, start) + change + text.slice(end),
      content,
    );
}

function suggestion(
  content: string,
  start: number,
  end: number,
  change: string,
): ArtifactSuggestion {
  return {
    id: `s-${start}`,
    author: 'agent',
    createdAt: '2026-12-12T00:00:00.000Z',
    anchor: anchorAt(content, { start, end }),
    change,
  };
}

describe('diffText', () => {
  it('joins word edits a couple of words apart into one change', () => {
    const old = 'Every plan needs a clear next step.\n';
    const next = 'Every plan needs one next step you can do today.\n';

    expect(diffText(old, next)).toEqual([
      { start: 17, end: 34, change: 'one next step you can do today' },
    ]);
  });

  it('keeps edits in different lines apart', () => {
    const old = '# Title\n\nFirst line here.\n\nSecond line here.\n';
    const next = '# Title\n\nFirst line there.\n\nSecond line now.\n';
    const changes = diffText(old, next);

    expect(changes).toHaveLength(2);
    expect(apply(old, changes)).toBe(next);
  });

  it('widens a change that crosses markdown syntax to its whole line', () => {
    const old = 'The **quick** [fox](https://a.test) jumps.\n';
    const next = 'The quick fox jumps.\n';

    expect(diffText(old, next)).toEqual([{ start: 0, end: old.length, change: next }]);
  });

  it('keeps a word change inside formatting at word level', () => {
    const old = 'The **quick** [fox](https://a.test) jumps.\n';
    const next = 'The **slow** [fox](https://a.test) jumps.\n';

    expect(diffText(old, next)).toEqual([{ start: 6, end: 11, change: 'slow' }]);
  });

  it('turns inserted and deleted lines into one change each', () => {
    const old = 'a\nb\nc\n';
    const next = 'a\nnew\nb\n';
    const changes = diffText(old, next);

    expect(apply(old, changes)).toBe(next);
  });

  it('round-trips random edits', () => {
    const words = ['alpha', 'beta', '**bold**', 'gamma', '\n', '| a | b |\n', 'delta', ' '];
    let seed = 7;
    const random = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;

      return seed / 2147483648;
    };

    const text = (length: number) =>
      Array.from({ length }, () => words[Math.floor(random() * words.length)]).join(' ');

    for (let round = 0; round < 200; round++) {
      const old = text(30);
      const next = text(30);

      expect(apply(old, diffText(old, next))).toBe(next);
    }
  });

  it('returns nothing for equal text', () => {
    expect(diffText('same', 'same')).toEqual([]);
  });
});

describe('anchors', () => {
  it('lands on the second of two identical table rows, not the first', () => {
    const content = '| a | b |\n| - | - |\n| x | y |\n| x | y |\n\nAfter.\n';
    const second = content.lastIndexOf('| x | y |');
    const anchor = anchorAt(content, { start: second, end: second + 9 });

    expect(locateSuggestion(content, anchor)).toEqual({ start: second, end: second + 9 });
  });

  it('survives an unrelated edit elsewhere', () => {
    const content = `Intro.\n\n${'Filler text. '.repeat(10)}\n\nThe target sentence.\n`;
    const start = content.indexOf('target');
    const s = suggestion(content, start, start + 6, 'chosen');
    const edited = content.replace('Intro.', 'A new intro.');

    expect(applySuggestion(edited, s)).toMatchObject({
      content: edited.replace('target', 'chosen'),
    });
  });

  it('orphans when the text matches more than one place', () => {
    const content = 'One fox. Two fox.';
    const s = suggestion(content, 4, 7, 'cat');

    expect(applySuggestion('One fox. Two fox. One fox. Two fox.', s)).toEqual({
      orphaned: 'This text now appears in more than one place.',
    });
  });

  it('falls back to less context when the text right beside it changed', () => {
    const content = 'One two three four five six seven.';
    const start = content.indexOf('four');
    const s = suggestion(content, start, start + 4, '4');
    const edited = content.replace('three', '3');

    expect(applySuggestion(edited, s)).toMatchObject({ content: 'One two 3 4 five six seven.' });
  });

  it('orphans rather than move to another occurrence', () => {
    const content = 'cat and dog';
    const s = suggestion(content, 0, 3, 'cow');
    const edited = 'the cat sat; a cat ran';

    expect(applySuggestion(edited, s)).toHaveProperty('orphaned');
  });

  it('never lands on another occurrence once its own text and context are gone', () => {
    const content = 'Alpha fox one.\n\nBeta fox two.\n';
    const anchor = anchorAt(content, { start: 6, end: 9 });

    expect(locateSuggestion('Beta fox two.\n', anchor)).toHaveProperty('orphaned');
  });

  it('orphans when the quote is gone', () => {
    const content = 'cat and dog';
    const s = suggestion(content, 0, 3, 'cow');

    expect(applySuggestion('bird and dog', s)).toEqual({ orphaned: "Can't find this text." });
  });

  it('inserts into an empty document', () => {
    const s = suggestion('', 0, 0, 'Hello');

    expect(applySuggestion('', s)).toEqual({
      content: 'Hello',
      change: { start: 0, end: 0, change: 'Hello' },
    });
  });
});

describe('orphans', () => {
  const at = (content: string, word: string) => {
    const start = content.indexOf(word);

    return anchorAt(content, { start, end: start + word.length });
  };

  it.each([
    ['a shared prefix', 'The fox one.\nThe fox two.\n', 'The fox two.\n', 'fox'],
    ['a shared suffix', 'Alpha fox jumps.\nBeta fox jumps.\n', 'Beta fox jumps.\n', 'fox'],
    ['list items', '- buy milk today\n- buy eggs today\n', '- buy eggs today\n', 'buy'],
    ['table rows', '| x | y |\n| z | y |\n', '| z | y |\n', 'y'],
  ])(
    'never moves to the line left after its own is deleted: %s',
    (_name, content, edited, word) => {
      expect(locateSuggestion(edited, at(content, word))).toHaveProperty('orphaned');
    },
  );

  it('follows text at the start or end of the document when the other side changed', () => {
    expect(locateSuggestion('Fox walks fast.\n', at('Fox runs fast.\n', 'Fox'))).toEqual({
      start: 0,
      end: 3,
    });
    expect(locateSuggestion('It was a fox', at('It is a fox', 'fox'))).toEqual({
      start: 9,
      end: 12,
    });
  });

  it('keeps an insertion when one side changed, but not an empty-document one once text exists', () => {
    const content = 'Alpha beta gamma delta.';
    const insertion = anchorAt(content, { start: 11, end: 11 });

    expect(locateSuggestion('Alpha beta gamma DELTA.', insertion)).toEqual({ start: 11, end: 11 });
    expect(locateSuggestion('x', anchorAt('', { start: 0, end: 0 }))).toHaveProperty('orphaned');
  });
});

describe('exact diffs', () => {
  it('neither joins nor widens, so a change beside a word stays beside it', () => {
    const old = 'The quick fox jumps.\n';
    const next = 'The slow fox leaps.\n';
    const changes = diffText(old, next, { exact: true });

    expect(changes.map(({ start, end }) => old.slice(start, end))).toEqual(['quick', 'jumps']);
    expect(apply(old, changes)).toBe(next);
  });
});

describe('touchedSuggestion', () => {
  const content = 'Ship on Friday after review.';
  const start = content.indexOf('Friday');
  const open = suggestion(content, start, start + 6, 'Monday');

  it('finds a change over the suggestion text', () => {
    expect(touchedSuggestion(content, [{ start: start + 2, end: start + 3 }], [open])).toBe(open);
  });

  it('ignores changes beside it', () => {
    const edits = [
      { start: 0, end: 4 },
      { start: start + 6, end: start + 6 },
      { start, end: start },
    ];

    expect(touchedSuggestion(content, edits, [open])).toBeUndefined();
  });

  it('protects an insertion point from a change across it', () => {
    const point = suggestion(content, start, start, 'late ');

    expect(touchedSuggestion(content, [{ start: start - 1, end: start + 1 }], [point])).toBe(point);
  });
});

describe('matchRanges', () => {
  it('counts matches as split does', () => {
    expect(matchRanges('aaaa', 'aa')).toEqual([
      { start: 0, end: 2 },
      { start: 2, end: 4 },
    ]);
  });
});

describe('followSuggestions', () => {
  it('keeps a suggestion on its text when a similar sentence is added next to it', () => {
    const old = 'We ship in 2025.\n';
    const next = 'We ship in 2025.\nWe hire in 2025.\n';
    const open = suggestion(old, 11, 15, '2026');
    const [followed] = followSuggestions(old, next, [open]);

    expect(applySuggestion(next, followed)).toMatchObject({
      content: 'We ship in 2026.\nWe hire in 2025.\n',
    });
  });

  it('moves a suggestion by text inserted right at its start', () => {
    const old = 'Alpha beta.\n';
    const next = 'Alpha very beta.\n';
    const [followed] = followSuggestions(old, next, [suggestion(old, 6, 10, 'BETA')]);

    expect(locateSuggestion(next, followed.anchor)).toEqual({ start: 11, end: 15 });
  });

  it('uses the actual boundary when identical snapshots could mean either insertion', () => {
    const old = 'Ship.';
    const next = 'Ship v1. Ship.';
    const open = suggestion(old, 0, 4, 'Launch');
    const [before] = followSuggestions(
      old,
      next,
      [open],
      [{ start: 0, end: 0, change: 'Ship v1. ' }],
    );

    const [after] = followSuggestions(
      old,
      next,
      [open],
      [{ start: 4, end: 4, change: ' v1. Ship' }],
    );

    const [unknown] = followSuggestions(old, next, [open]);

    expect(applySuggestion(next, before)).toMatchObject({ content: 'Ship v1. Launch.' });
    expect(applySuggestion(next, after)).toMatchObject({ content: 'Launch v1. Ship.' });
    expect(applySuggestion(next, unknown)).toHaveProperty('orphaned');
  });

  it('does not revive a lost target when the same words reappear', () => {
    const old = 'Alpha beta.\n';
    const open = suggestion(old, 6, 10, 'BETA');

    const next = 'Alpha gamma.\n';
    const [lost] = followSuggestions(old, next, [open]);
    const [again] = followSuggestions(next, old, [lost]);

    expect(lost.anchor).toMatchObject(open.anchor);
    expect(applySuggestion(old, again)).toHaveProperty('orphaned');
  });
});
