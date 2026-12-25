import { describe, expect, it } from 'vitest';

import { matchesModelSearch } from '../../../../packages/ui/src/chat/model-search';

describe('model search', () => {
  it.each(['claude sonnet', 'claude-sonnet', 'claudesonnet', 'CLAUDE__SONNET'])(
    'matches name query %s',
    (query) => {
      expect(matchesModelSearch(query, ['Claude Sonnet 4.5'])).toBe(true);
    },
  );

  it('collapses punctuation and whitespace while preserving Unicode letters and numbers', () => {
    expect(matchesModelSearch('éclairモデル', ['Éclair モデル'])).toBe(true);
  });

  it('matches a full ID even when the display name differs', () => {
    expect(
      matchesModelSearch('nova-micro-v1', [
        'Nova Micro',
        'bedrock/amazon.nova-micro-v1:0',
        'bedrock',
      ]),
    ).toBe(true);
  });

  it('matches the provider', () => {
    expect(matchesModelSearch('BEDROCK', ['Nova Micro', 'bedrock'])).toBe(true);
  });

  it.each(['', '   ', ' -- ', '(', '[', '*'])(
    'treats query %s as empty without constructing a regex',
    (query) => {
      expect(matchesModelSearch(query, ['Any model'])).toBe(true);
    },
  );

  it.each(['nova[micro', 'nova(micro', 'nova*micro'])(
    'matches punctuation query %s with plain substrings',
    (query) => {
      expect(matchesModelSearch(query, ['Nova Micro'])).toBe(true);
    },
  );

  it('rejects an unrelated query', () => {
    expect(
      matchesModelSearch('sonnet', ['Nova Micro', 'bedrock/amazon.nova-micro-v1:0', 'bedrock']),
    ).toBe(false);
  });

  it('does not match a query split across separate values', () => {
    expect(matchesModelSearch('bedrock nova', ['Nova Micro', 'bedrock'])).toBe(false);
  });
});
