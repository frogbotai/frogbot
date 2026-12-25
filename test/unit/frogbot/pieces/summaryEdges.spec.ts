import { describe, expect, it, vi } from 'vitest';

vi.mock('frogbot/pieces', () => import('../../../../packages/frogbot/src/exports/pieces.js'));

vi.mock(
  '@frogbotai/piece-google',
  () => import('../../../../packages/pieces/piece-google/src/index.js'),
);

vi.mock(
  '@frogbotai/piece-http',
  () => import('../../../../packages/pieces/piece-http/src/index.js'),
);

import { bare, host, quoted, times } from '../../../../packages/frogbot/src/exports/pieces.js';
import { pieceFactoryDefinition } from '../../../../packages/frogbot/src/pieces/definePiece.js';
import type { PieceActionDefinition } from '../../../../packages/frogbot/src/pieces/types.js';
import { createAirtable } from '../../../../packages/pieces/piece-airtable/src/index.js';
import { createBraveSearch } from '../../../../packages/pieces/piece-brave-search/src/index.js';
import { createDateHelper } from '../../../../packages/pieces/piece-date-helper/src/index.js';
import { createDropbox } from '../../../../packages/pieces/piece-dropbox/src/index.js';
import { createExa } from '../../../../packages/pieces/piece-exa/src/index.js';
import { createGithub } from '../../../../packages/pieces/piece-github/src/index.js';
import { createGmail } from '../../../../packages/pieces/piece-gmail/src/index.js';
import { createGoogleSheets } from '../../../../packages/pieces/piece-google-sheets/src/index.js';
import { createGraphql } from '../../../../packages/pieces/piece-graphql/src/index.js';
import { createHttp } from '../../../../packages/pieces/piece-http/src/index.js';
import { createHubSpot } from '../../../../packages/pieces/piece-hubspot/src/index.js';
import { createJira } from '../../../../packages/pieces/piece-jira/src/index.js';
import { createLinear } from '../../../../packages/pieces/piece-linear/src/index.js';
import { createMicrosoftOutlook } from '../../../../packages/pieces/piece-microsoft-outlook/src/index.js';
import { createSlack } from '../../../../packages/pieces/piece-slack/src/index.js';
import { createStripe } from '../../../../packages/pieces/piece-stripe/src/index.js';
import { createTelegramBot } from '../../../../packages/pieces/piece-telegram-bot/src/index.js';
import { createTwilio } from '../../../../packages/pieces/piece-twilio/src/index.js';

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

  it('jira names an issue key bare', () => {
    expect(say(createJira, 'getIssue', [{ issueKey: 'OPS-12' }])).toBe('got Jira issue OPS-12');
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

  it.each(['U01ABCDEF23', 'W01ABCDEF23', 'C01ABCDEF23'])(
    'slack leaves the id %s out of the line',
    (channel) => {
      expect(say(createSlack, 'sendChannelMessage', [{ channel }])).toBe('sent a Slack message');
    },
  );

  it('slack names a channel by its name', () => {
    expect(say(createSlack, 'sendChannelMessage', [{ channel: 'general' }])).toBe(
      'sent a Slack message to “#general”',
    );
  });

  it.each([
    [':thumbsup:', 'reacted with :thumbsup: in Slack'],
    [' : ', 'added a Slack reaction'],
    ['   ', 'added a Slack reaction'],
  ])('slack addReaction with %j', (reaction, text) => {
    expect(say(createSlack, 'addReaction', [{ reaction }])).toBe(text);
  });

  it.each([
    [
      'createPaymentIntent',
      { amount: 500, currency: 'usd' },
      'created a Stripe payment intent for 500 USD',
    ],
    [
      'createPaymentIntent',
      { amount: 500, currency: '   ' },
      'created a Stripe payment intent for 500',
    ],
    [
      'createPrice',
      { productId: 'p', unitAmount: 900, currency: '' },
      'created a Stripe price of 900',
    ],
    [
      'createPrice',
      { productId: 'p', unitAmount: 900, currency: 'eur ' },
      'created a Stripe price of 900 EUR',
    ],
  ])('stripe %s leaves a blank currency out', (slug, input, text) => {
    expect(say(createStripe, slug, [input])).toBe(text);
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

    expect(line).toBe(`“a b ${'c'.repeat(35)}…”`);
    expect(Array.from(line.slice(1, -1))).toHaveLength(40);
    expect(quoted('😀'.repeat(50), (subject) => subject, 'none')).toBe(`“${'😀'.repeat(39)}…”`);
  });

  it('quotes in curly quotes, so an apostrophe inside reads clearly', () => {
    expect(quoted("can't log in", (subject) => `searched for ${subject}`, 'none')).toBe(
      "searched for “can't log in”",
    );
  });

  it('names an identifier bare, cut at 80 characters', () => {
    expect(bare('  OPS-12 ', (key) => `got ${key}`, 'none')).toBe('got OPS-12');
    expect(bare('  ', (key) => key, 'none')).toBe('none');
    expect(Array.from(bare('a'.repeat(100), (key) => key, 'none'))).toHaveLength(80);
  });

  it('says how many times a call with no subject ran', () => {
    const summary = times('listed users');

    expect(summary({ calls: [{}] })).toBe('listed users');
    expect(summary({ calls: [{}, {}, {}] })).toBe('listed users 3 times');
  });

  it('gives a URL’s host without www., and nothing for a URL with no host', () => {
    expect(host('https://www.example.com/a')).toBe('example.com');
    expect(host('mailto:a@b.example')).toBeUndefined();
    expect(host('not a url')).toBeUndefined();
  });

  it.each([
    [createHttp, 'fetchPage', { url: longHostUrl }, `read ${longHost}`],
    [createHttp, 'fetchPage', { url: 'https://www.example.com/a' }, 'read example.com'],
    [
      createHttp,
      'sendRequest',
      { url: longHostUrl, method: 'POST' },
      `sent a POST request to ${longHost}`,
    ],
    [createExa, 'findSimilarPages', { url: longHostUrl }, `searched for pages like ${longHost}`],
    [
      createGraphql,
      'sendRequest',
      { url: longHostUrl, query: '{ a }' },
      `sent a GraphQL request to ${longHost}`,
    ],
  ] as const)('names a host bare and whole: %#', (factory, slug, input, line) => {
    expect(say(factory, slug, [input])).toBe(line);
  });

  it('jira searchIssues never quotes JQL', () => {
    const jql = 'project = OPS AND status = "In Progress" ORDER BY created DESC';

    expect(say(createJira, 'searchIssues', [{ jql }])).toBe('searched Jira issues');
    expect(say(createJira, 'searchIssues', [{ jql }, { jql }])).toBe(
      'searched Jira issues 2 times',
    );
  });

  it.each([
    [[{ subject: 'Q3', draft: false }], 'sent email “Q3” with Gmail'],
    [[{ subject: '', draft: true }], 'drafted an email with Gmail'],
    [[{ draft: false }, { draft: false }], 'sent 2 emails with Gmail'],
    [[{ draft: true }, { draft: true }], 'drafted 2 emails in Gmail'],
    [[{ draft: false }, { draft: true }], 'sent 1 and drafted 1 emails in Gmail'],
  ])('gmail send names the product once: %#', (inputs, line) => {
    expect(say(createGmail, 'send', inputs)).toBe(line);
  });

  it('hubspot counts unsubscribed contacts', () => {
    const email = 'a@b.example';

    expect(say(createHubSpot, 'removeEmailSubscription', [{ email }, { email }, { email }])).toBe(
      'unsubscribed 3 contacts from HubSpot emails',
    );
  });

  it('google sheets updateRows makes no "0 rows" claim', () => {
    expect(say(createGoogleSheets, 'updateRows', [{ rows: [{ values: ['a'] }] }])).toBe(
      'updated rows in Google Sheets',
    );
  });

  it('date helper labels are in sentence case', () => {
    const labels = (
      pieceFactoryDefinition(createDateHelper as never).actions as PieceActionDefinition[]
    ).map(({ label }) => (typeof label === 'object' ? (label as { en: string }).en : label));

    for (const label of labels) expect(label).toMatch(/^[A-Z][^A-Z]*$/);
  });

  it('customApiCall leaves the query string out', () => {
    expect(
      say(createAirtable, 'customApiCall', [
        { method: 'GET', path: '/meta/bases?offset=abc&token=secret' },
      ]),
    ).toBe('called the Airtable API (GET /meta/bases)');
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

  it.each([
    [[true, true], 'drafted 2 Outlook replies'],
    [[false, false], 'replied to 2 Outlook emails'],
    [[false, true, false], 'replied to 2 Outlook emails and drafted 1 reply'],
    [[true, false, true], 'replied to 1 Outlook email and drafted 2 replies'],
  ])('outlook replyToEmail counts drafts as drafted: %j', (drafts, line) => {
    expect(
      say(
        createMicrosoftOutlook,
        'replyToEmail',
        drafts.map((draft) => ({ messageId: 'm', body: 'Hi', draft })),
      ),
    ).toBe(line);
  });

  it('slack drops the space after a channel’s #', () => {
    expect(say(createSlack, 'sendChannelMessage', [{ channel: '# ops' }])).toBe(
      'sent a Slack message to “#ops”',
    );
  });

  it('slack customApiCall leaves the query string out', () => {
    expect(
      say(createSlack, 'customApiCall', [
        { method: 'GET', path: 'users.lookupByEmail?email=jane@acme.com&token=secret' },
      ]),
    ).toBe('called the Slack API (GET users.lookupByEmail)');
  });

  it.each([
    [createTwilio, 'sendSms', { from: '+1', to: '+14155550123', body: 'Hi' }, 'sent a Twilio SMS'],
    [
      createTwilio,
      'lookupPhoneNumber',
      { phoneNumber: '+14155550123' },
      'looked up a phone number in Twilio',
    ],
    [createTwilio, 'makeCall', { from: '+1', to: '+14155550123' }, 'made a Twilio call'],
    [
      createTelegramBot,
      'sendPoll',
      { chatId: '1', question: 'Should we roll back?', options: ['y', 'n'] },
      'sent a Telegram poll',
    ],
  ] as const)('leaves phone numbers and poll questions out: %#', (factory, slug, input, line) => {
    expect(say(factory, slug, [input])).toBe(line);
  });
});

const secretUrl = 'https://u:p@h.example/x?token=secret#f';
const longHost = 'my-bucket-name.s3.us-west-2.amazonaws.com';
const longHostUrl = `https://${longHost}/report.pdf?X-Amz-Signature=abc`;
