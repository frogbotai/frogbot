import { describe, expect, it, vi } from 'vitest';

vi.mock('frogbot/pieces', () => import('../../../packages/frogbot/src/exports/pieces.js'));

import type { QuestionInput } from '../../../packages/frogbot/src/exports/pieces.js';
import { githubQuestions } from '../../../packages/pieces/piece-github/src/questions.js';

type Question = QuestionInput['questions'][number];

const color: Question = {
  header: 'Color',
  question: 'Which color?',
  options: [{ label: 'Red' }, { label: 'Blue' }],
  custom: true,
};

async function posted(question: Question): Promise<string[]> {
  const posts: string[] = [];

  const postMessage = (_thread: string, { raw }: { raw: string }) => {
    posts.push(raw);

    return Promise.resolve({ id: String(posts.length), raw: {} });
  };

  await githubQuestions.render({
    calls: [{ toolCallId: 'call-1', input: { questions: [question] } }],
    thread: { id: 'github:frogbotai/frogbot:issue:12', adapter: { postMessage } },
  } as never);

  return posts;
}

describe('GitHub question comments', () => {
  it('breaks issue references, so a question links nothing', async () => {
    const [page] = await posted({ ...color, question: 'See #12, GH-12 and gh-3' });

    expect(page).not.toMatch(/#12|GH-12|gh-3/);
    expect(page.replaceAll('\u200b', '')).toContain('See #12, GH-12 and gh-3');
  });

  it('asks for a new comment and fits each page in a GitHub comment', async () => {
    const label = 'x'.repeat(65_536 * 2);
    const pages = await posted({ ...color, options: [{ label }] });

    expect(pages.length).toBeGreaterThan(2);
    expect(pages.every((page) => page.length <= 65_536)).toBe(true);
    expect(pages.at(-1)).toContain('Reply in a new comment:');
  });
});
