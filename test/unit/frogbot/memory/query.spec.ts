import { describe, expect, it } from 'vitest';

import {
  anyWordQuery,
  memoryQueryWords,
} from '../../../../packages/frogbot/src/memory/database/dedupe.js';

describe('memory query words', () => {
  it('drops stopwords and 1-letter words from the lexical query', () => {
    expect(anyWordQuery('What is the status of the project?')).toBe('status or project');
    expect(memoryQueryWords("What's the client's email?")).toEqual(['client', 'email']);
  });

  it('leaves nothing to search for a trivial prompt', () => {
    for (const prompt of ['ok', 'Thanks!', 'Hello there.', 'yes please', 'a']) {
      expect(memoryQueryWords(prompt)).toEqual([]);
      expect(anyWordQuery(prompt)).toBeUndefined();
    }
  });

  it('keeps uppercase acronyms that look like stopwords', () => {
    expect(memoryQueryWords('IT?')).toEqual(['it']);
    expect(memoryQueryWords('Who runs the US office?')).toEqual(['runs', 'us', 'office']);
    expect(memoryQueryWords('WHO guidance')).toEqual(['who', 'guidance']);
  });

  it('still drops filler and shouted stopwords', () => {
    for (const prompt of ['OK', 'THANKS!', 'Ok', 'HI']) {
      expect(memoryQueryWords(prompt)).toEqual([]);
    }

    expect(memoryQueryWords('WHAT IS THE PLAN')).toEqual(['plan']);
  });

  it('keeps one-character CJK words', () => {
    expect(memoryQueryWords('茶')).toEqual(['茶']);
    expect(memoryQueryWords('猫?')).toEqual(['猫']);
  });
});
