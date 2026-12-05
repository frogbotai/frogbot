import { describe, expect, it } from 'vitest';

import { searchResults } from '../../../packages/plugins/plugin-deep-research/src/search.js';

describe('searchResults', () => {
  it("reads Brave Search's searchWeb output", () => {
    expect(
      searchResults({
        web: {
          results: [
            {
              url: 'https://a.example',
              title: 'A',
              description: 'First.',
              extra_snippets: ['More.'],
            },
          ],
        },
      }),
    ).toEqual([{ url: 'https://a.example', title: 'A', text: 'First.\nMore.' }]);
  });

  it("reads Exa's search output", () => {
    expect(searchResults([{ url: 'https://b.example', title: 'B', text: 'Body.' }])).toEqual([
      { url: 'https://b.example', title: 'B', text: 'Body.' },
    ]);
  });

  it('skips results without an http URL and uses the URL when the title is missing', () => {
    expect(
      searchResults({
        results: [{ url: 'ftp://x' }, { title: 'none' }, { url: 'https://c.example' }],
      }),
    ).toEqual([{ url: 'https://c.example', title: 'https://c.example', text: '' }]);
  });

  it('returns nothing for output it does not recognise', () => {
    expect(searchResults('nope')).toEqual([]);
    expect(searchResults({ web: {} })).toEqual([]);
  });
});
