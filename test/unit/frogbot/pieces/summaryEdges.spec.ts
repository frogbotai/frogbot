import { describe, expect, it, vi } from 'vitest';

vi.mock('frogbot/pieces', () => import('../../../../packages/frogbot/src/exports/pieces.js'));

vi.mock(
  '@frogbotai/piece-google',
  () => import('../../../../packages/pieces/piece-google/src/index.js'),
);

import { host, quoted } from '../../../../packages/frogbot/src/exports/pieces.js';
import { pieceFactoryDefinition } from '../../../../packages/frogbot/src/pieces/definePiece.js';
import type { PieceActionDefinition } from '../../../../packages/frogbot/src/pieces/types.js';
import { createBraveSearch } from '../../../../packages/pieces/piece-brave-search/src/index.js';
import { createDropbox } from '../../../../packages/pieces/piece-dropbox/src/index.js';
import { createExa } from '../../../../packages/pieces/piece-exa/src/index.js';
import { createGithub } from '../../../../packages/pieces/piece-github/src/index.js';
import { createGoogleSheets } from '../../../../packages/pieces/piece-google-sheets/src/index.js';
import { createGraphql } from '../../../../packages/pieces/piece-graphql/src/index.js';
import { createHttp } from '../../../../packages/pieces/piece-http/src/index.js';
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

  it.each([
    [createHttp, 'fetchPage', { url: secretUrl }],
    [createHttp, 'sendRequest', { url: secretUrl, method: 'GET' }],
    [createExa, 'findSimilarPages', { url: secretUrl }],
    [createGraphql, 'sendRequest', { url: secretUrl, query: '{ a }' }],
  ] as const)('names only the host of a URL: %o %s', (factory, slug, input) => {
    const line = say(factory, slug, [input]);

    expect(line).toContain('h.example');

    for (const hidden of ['u:p', 'token', 'secret', '/x', '#f']) expect(line).not.toContain(hidden);
  });

  it('collapses whitespace and cuts a long subject to 40 characters', () => {
    const line = quoted(`  a\n\tb   ${'c'.repeat(80)}  `, (subject) => subject, 'none');

    expect(line).toBe(`'a b ${'c'.repeat(35)}…'`);
    expect(Array.from(line.slice(1, -1))).toHaveLength(40);
    expect(quoted('😀'.repeat(50), (subject) => subject, 'none')).toBe(`'${'😀'.repeat(39)}…'`);
    expect(host('not a url')).toBeUndefined();
  });

  it.each([
    ['getIssue', { issueNumber: 12 }, 'got GitHub issue acme/web#12'],
    ['updateIssue', { issueNumber: 12, state: 'closed' }, 'closed GitHub issue acme/web#12'],
    [
      'createIssueComment',
      { issueNumber: 12, comment: 'Hi' },
      'commented on GitHub issue acme/web#12',
    ],
  ])('github %s names the repository', (slug, input, line) => {
    expect(
      say(createGithub, slug, [{ repository: { owner: 'acme', repo: 'web' }, ...input }]),
    ).toBe(line);
  });
});

const secretUrl = 'https://u:p@h.example/x?token=secret#f';
