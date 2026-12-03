import { describe, expect, it, vi } from 'vitest';

vi.mock('frogbot/pieces', () => import('../../../../packages/frogbot/src/exports/pieces.js'));

vi.mock(
  '@frogbotai/piece-google',
  () => import('../../../../packages/pieces/piece-google/src/index.js'),
);

import { pieceFactoryDefinition } from '../../../../packages/frogbot/src/pieces/definePiece.js';
import type { PieceActionDefinition } from '../../../../packages/frogbot/src/pieces/types.js';
import { createBraveSearch } from '../../../../packages/pieces/piece-brave-search/src/index.js';
import { createDropbox } from '../../../../packages/pieces/piece-dropbox/src/index.js';
import { createExa } from '../../../../packages/pieces/piece-exa/src/index.js';
import { createGoogleSheets } from '../../../../packages/pieces/piece-google-sheets/src/index.js';
import { createJira } from '../../../../packages/pieces/piece-jira/src/index.js';
import { createLinear } from '../../../../packages/pieces/piece-linear/src/index.js';

type Summarize = Extract<
  NonNullable<PieceActionDefinition['summary']>,
  (...args: never[]) => string
>;

const i18n = {
  language: 'en',
  fallbackLanguage: 'en',
  t: (key: string) => key,
} as Parameters<Summarize>[0]['i18n'];

function say(factory: unknown, slug: string, inputs: Record<string, unknown>[]): string {
  const actions = pieceFactoryDefinition(factory as never).actions as PieceActionDefinition[];
  const summarize = actions.find((action) => action.slug === slug)?.summary as Summarize;

  return summarize({ calls: inputs.map((input) => ({ input })), i18n, t: i18n.t });
}

describe('piece summary edge cases', () => {
  it.each(['getIssue', 'listComments', 'listWatchers', 'addComment', 'updateIssue'])(
    'jira %s leaves a numeric issue id out of the line',
    (slug) => {
      expect(say(createJira, slug, [{ issueKey: '10042' }])).not.toContain('10042');
    },
  );

  it('jira quotes an issue key', () => {
    expect(say(createJira, 'getIssue', [{ issueKey: 'OPS-12' }])).toBe("got Jira issue 'OPS-12'");
    expect(say(createJira, 'getIssue', [{ issueKey: '10042' }])).toBe('got a Jira issue');
  });

  it('google sheets updateRows counts only the entries with a row', () => {
    const rows = [{ row: 5, values: ['a'] }, { values: ['b'] }, { values: ['c'] }];

    expect(say(createGoogleSheets, 'updateRows', [{ rows }])).toBe(
      'updated a row in Google Sheets',
    );
  });

  it.each([
    [createLinear, 'createIssue', { teamId: 't', title: '' }, 'created a Linear issue'],
    [createLinear, 'updateProject', { projectId: 'p', name: '' }, 'updated a Linear project'],
    [createDropbox, 'deleteFile', { path: '' }, 'deleted a Dropbox file'],
    [createBraveSearch, 'searchWeb', { query: '   ' }, 'searched the web'],
  ])('a blank subject is left out: %#', (factory, slug, input, text) => {
    expect(say(factory, slug, [input])).toBe(text);
  });

  it('exa findSimilarPages counts its searches', () => {
    const url = 'https://example.com/a';

    expect(say(createExa, 'findSimilarPages', [{ url }, { url }, { url }])).toBe(
      'searched for similar pages 3 times',
    );
  });
});
