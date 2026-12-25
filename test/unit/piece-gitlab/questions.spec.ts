import { describe, expect, it, vi } from 'vitest';

vi.mock('frogbot/pieces', () => import('../../../packages/frogbot/src/exports/pieces.js'));

import type { QuestionInput } from '../../../packages/frogbot/src/exports/pieces.js';
import { gitlabQuestions } from '../../../packages/pieces/piece-gitlab/src/questions.js';

type Question = QuestionInput['questions'][number];

const color: Question = {
  header: 'Color',
  question: 'Which color?',
  options: [{ label: 'Red' }, { label: 'Blue' }],
  multiple: true,
  custom: true,
};

const call = (question: Question) =>
  ({ toolCallId: 'call-1', input: { questions: [question] } }) as never;

const thread = (adapter: object) =>
  ({ id: 'gitlab:42:mr:7:6a9c1750b37d513a43987b574953fceb50b03ce7', adapter }) as never;

async function posted(question: Question): Promise<string[]> {
  const posts: string[] = [];

  const postMessage = (_thread: string, { raw }: { raw: string }) => {
    posts.push(raw);

    return Promise.resolve({ id: String(posts.length), raw: {} });
  };

  await gitlabQuestions('gitlab').render({
    calls: [call(question)],
    thread: thread({ postMessage }),
  } as never);

  return posts;
}

describe('GitLab question comments', () => {
  it('breaks GitLab references, so a question links nothing', async () => {
    const [page] = await posted({ ...color, question: 'See #12, !7, $3, %v1, ~bug and &5' });

    expect(page).not.toMatch(/#12|!7|\$3|%v1|[^\\]~bug|[^\\]&5/);
    expect(page.replaceAll('\u200b', '').replace(/\\(.)/g, '$1')).toContain(
      'See #12, !7, $3, %v1, ~bug and &5',
    );
  });

  it('never offers or answers /approve, a GitLab quick action', async () => {
    const [page] = await posted(color);

    expect(page).toContain('Reply in this thread:');
    expect(page).not.toMatch(/\/approve/);

    const parse = (body: string) =>
      gitlabQuestions('gitlab').parse({
        call: call(color),
        interaction: {
          type: 'message',
          message: { id: '200', text: body, raw: { note: { body } }, author: {} } as never,
        },
        question: { messages: [], revision: 0, state: { q: 0, answers: [], by: [] } },
        settled: false,
      });

    expect(parse('/approve')).toEqual({ kind: 'ignore' });
    expect(parse('/approve 1')).toEqual({ kind: 'ignore' });
  });

  it('names who answered when the piece has a custom slug', async () => {
    const edits: string[] = [];

    const editMessage = (_thread: string, _id: string, { raw }: { raw: string }) => {
      edits.push(raw);

      return Promise.resolve({});
    };

    await gitlabQuestions('gitlab-self-hosted').settled({
      actor: {
        user: null,
        channel: { piece: 'gitlab-self-hosted', id: '7', username: 'bob' },
      },
      call: call(color),
      client: {},
      outcome: { output: { answers: [{ header: 'Color', selected: ['Blue'] }] } },
      question: {
        messages: [{ id: '100', postedAt: '', question: 0 }],
        revision: 0,
        state: { q: 0, answers: [], by: [] },
      },
      req: {} as never,
      thread: thread({ editMessage }),
    });

    expect(edits[0]).toContain('Answered by `@bob`');
  });
});
