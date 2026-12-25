import { describe, expect, it } from 'vitest';

import {
  catalogDefinitions,
  catalogProblems,
  checkErrors,
  codePrefix,
  docsPage,
  errorsPage,
  mdxText,
} from '../../../scripts/check-errors.mjs';
import { headingSlug } from '../../../scripts/lib/markdown.mjs';

const PAGES: Record<string, { title: string; headings: Map<string, string> }> = {
  'authentication/overview': {
    title: 'Authentication',
    headings: new Map([['sign-in', 'Sign in']]),
  },
  'plugins/forms': { title: 'Forms', headings: new Map() },
};

const lookup = (page: string) => PAGES[page];

const CORE_CATALOG = `
const SIGN_IN = 'Sign in, then retry.';
const AUTH = '/authentication/overview';

const authErrors = {
  'auth.unauthenticated': {
    status: 401,
    title: 'Sign-in required.',
    hint: SIGN_IN,
    exit: 3,
    docs: '/authentication/overview#sign-in',
    causes: ['No session was sent.'],
    fix: ['Sign in.', 'Retry.'],
  },
  internal: { status: 500, title: 'Something went wrong.', hint: 'Retry once.', docs: AUTH },
} satisfies Record<string, ErrorDefinition>;

export const frogbotError = defineErrors({ ...authErrors });
`;

const FORMS_CATALOG = `
export const formError = defineErrors({
  'forms.busy': { status: 503, title: 'This form is busy.', hint: 'Try again.', retryable: true, docs: '/plugins/forms' },
  'busy': { status: 503, title: 'Busy.', hint: 'Try again.', docs: '/plugins/forms' },
  'forms.closed': { status: 410, title: 'This form is closed.', docs: '/plugins/forms' },
});
`;

const core = catalogDefinitions({
  file: 'packages/frogbot/src/errors/catalog.ts',
  source: CORE_CATALOG,
  packageName: 'frogbot',
});

const forms = catalogDefinitions({
  file: 'packages/plugins/plugin-forms/src/errors.ts',
  source: FORMS_CATALOG,
  packageName: '@frogbotai/plugin-forms',
});

const raisesAll = [
  "throw frogbotError('auth.unauthenticated'); frogbotError('internal');",
  "formError('forms.busy'); formError('busy'); formError('forms.closed');",
];

describe('catalogDefinitions', () => {
  it('reads each code with its status, title, hint, retryable, docs, causes and fix, resolving local constants', () => {
    expect(core).toEqual([
      expect.objectContaining({
        code: 'auth.unauthenticated',
        status: 401,
        title: 'Sign-in required.',
        hint: 'Sign in, then retry.',
        retryable: false,
        docs: '/authentication/overview#sign-in',
        causes: ['No session was sent.'],
        fix: ['Sign in.', 'Retry.'],
        package: 'frogbot',
        line: 6,
      }),
      expect.objectContaining({
        code: 'internal',
        status: 500,
        hint: 'Retry once.',
        docs: '/authentication/overview',
        causes: [],
      }),
    ]);
    expect(forms[0]).toMatchObject({ code: 'forms.busy', retryable: true });
  });
});

describe('codePrefix', () => {
  it("is the plugin's short name for a plugin and nothing for core", () => {
    expect(codePrefix('@frogbotai/plugin-import-export')).toBe('import-export.');
    expect(codePrefix('@frogbotai/plugin-mcp')).toBe('mcp.');
    expect(codePrefix('frogbot')).toBeUndefined();
  });
});

describe('catalogProblems', () => {
  it('names a definition without a hint and a plugin code without its prefix', () => {
    const messages = catalogProblems({
      definitions: [...core, ...forms],
      sources: raisesAll,
      lookup,
    }).map(({ message }) => message);

    expect(messages).toEqual(['busy must start with forms.', 'forms.closed has no hint.']);
  });

  it('names a code no source raises', () => {
    const messages = catalogProblems({
      definitions: core,
      sources: ["throw frogbotError('auth.unauthenticated');"],
      lookup,
    }).map(({ message }) => message);

    expect(messages).toEqual(['internal is never raised; remove it or throw it.']);
  });

  it('counts a code raised from a template when its reason is named elsewhere', () => {
    const [notReady] = catalogDefinitions({
      file: 'packages/frogbot/src/errors/catalog.ts',
      source:
        "const e = { 'search.not-ready': { status: 503, title: 'Building.', hint: 'Wait.', docs: '/plugins/forms' } };",
      packageName: 'frogbot',
    });

    const sources = ['frogbotError(`search.${reason}`);', "return 'not-ready';"];

    expect(catalogProblems({ definitions: [notReady], sources, lookup })).toEqual([]);
    expect(
      catalogProblems({ definitions: [notReady], sources: sources.slice(0, 1), lookup }),
    ).toHaveLength(1);
  });

  it('names a catalog entry whose status it cannot read', () => {
    const definitions = catalogDefinitions({
      file: 'packages/frogbot/src/errors/catalog.ts',
      source:
        "const e = { 'doc.gone': { status: GONE, title: 'Gone.', hint: 'Stop.', docs: '/plugins/forms' } };",
      packageName: 'frogbot',
    });

    expect(
      catalogProblems({ definitions, sources: ["'doc.gone'"], lookup }).map(
        ({ message }) => message,
      ),
    ).toEqual(['doc.gone has a status the check cannot read; write it as a number.']);
  });

  it('names a catalog entry whose status is a shorthand property', () => {
    const definitions = catalogDefinitions({
      file: 'packages/frogbot/src/errors/catalog.ts',
      source:
        "const status = 410; const e = { 'doc.gone': { status, title: 'Gone.', hint: 'Stop.', docs: '/plugins/forms' } };",
      packageName: 'frogbot',
    });

    expect(
      catalogProblems({ definitions, sources: ["'doc.gone'"], lookup }).map(
        ({ message }) => message,
      ),
    ).toEqual(['doc.gone has a status the check cannot read; write it as a number.']);
  });

  it('names a code two catalogs define', () => {
    const messages = catalogProblems({
      definitions: [...core, ...core.slice(0, 1)],
      sources: raisesAll,
      lookup,
    }).map(({ message }) => message);

    expect(messages).toEqual([
      'auth.unauthenticated is also defined at packages/frogbot/src/errors/catalog.ts:6.',
    ]);
  });

  it.each([
    [undefined, 'internal has no docs page; add `docs` with the page that explains it.'],
    [
      'authentication/overview',
      'internal docs authentication/overview must be a site path such as /memory/overview.',
    ],
    ['/memory/overview', 'internal docs /memory/overview names no page in docs/.'],
    [
      '/authentication/overview#nope',
      'internal docs /authentication/overview#nope names no heading on that page.',
    ],
  ])('names a docs link of %s that leads nowhere', (docs, message) => {
    const definition = { ...core[1], docs };

    expect(
      catalogProblems({ definitions: [definition], sources: raisesAll, lookup }).map(
        (problem) => problem.message,
      ),
    ).toEqual([message]);
  });
});

describe('docsPage', () => {
  it("reads a page's title and its headings by anchor", () => {
    const page = docsPage('rest-api/overview', () =>
      ['---', "title: 'REST API'", '---', '', '## Errors', '', '### Throw `frogbotError`'].join(
        '\n',
      ),
    );

    expect(page?.title).toBe('REST API');
    expect([...(page?.headings ?? [])]).toEqual([
      ['errors', 'Errors'],
      ['throw-frogboterror', 'Throw frogbotError'],
    ]);
  });

  it('skips headings inside code fences and suffixes repeated ones', () => {
    const page = docsPage('rest-api/overview', () =>
      [
        '---',
        'title: REST API',
        '---',
        '',
        '## Errors',
        '',
        '```md',
        '## Fenced',
        '```',
        '',
        '## Errors',
      ].join('\n'),
    );

    expect([...(page?.headings.keys() ?? [])]).toEqual(['errors', 'errors-1']);
  });

  it('is undefined for a page that does not exist', () => {
    expect(docsPage('no/such-page')).toBeUndefined();
  });

  it('slugs a heading the way the docs site anchors it', () => {
    expect(headingSlug('Run AI on users’ keys')).toBe('run-ai-on-users-keys');
  });
});

describe('errorsPage', () => {
  it('lists core first, then each plugin, with one anchored entry per code', () => {
    const page = errorsPage([...forms.slice(0, 1), ...core], lookup);

    expect(page.indexOf('## `frogbot`')).toBeLessThan(page.indexOf('## `@frogbotai/plugin-forms`'));
    expect(page).toContain(
      [
        '### <code id="forms.busy">forms.busy</code>',
        '',
        '`503` · Retryable',
        '',
        'This form is busy.',
        '',
        '**What to do:** Try again.',
        '',
        '**Read more:** [Forms](/plugins/forms)',
      ].join('\n'),
    );
  });

  it("adds a code's causes, numbered fix steps and the heading it links to", () => {
    const page = errorsPage(core, lookup);

    expect(page).toContain(
      [
        '`401` · Not retryable',
        '',
        'Sign-in required.',
        '',
        '**What to do:** Sign in, then retry.',
        '',
        '**Common causes**',
        '',
        '- No session was sent.',
        '',
        '**To fix**',
        '',
        '1. Sign in.',
        '2. Retry.',
        '',
        '**Read more:** [Authentication › Sign in](/authentication/overview#sign-in)',
      ].join('\n'),
    );
  });
});

describe('mdxText', () => {
  it('escapes braces and angle brackets that MDX would parse as an expression, outside inline code', () => {
    expect(mdxText('Send JSON, e.g. {"code":"123456"}, or `{ path }` as <body>.')).toBe(
      'Send JSON, e.g. \\{"code":"123456"\\}, or `{ path }` as \\<body>.',
    );
  });
});

describe('checkErrors', () => {
  const definitions = core;
  const sources = raisesAll;

  it('passes when the page matches the catalogs', () => {
    const current = errorsPage(definitions, lookup);

    expect(checkErrors({ definitions, sources, current, lookup }).problems).toEqual([]);
  });

  it('fails on a stale page', () => {
    const current = errorsPage(definitions.slice(0, 1), lookup);

    expect(checkErrors({ definitions, sources, current, lookup }).problems).toEqual([
      expect.objectContaining({
        file: 'docs/errors.mdx',
        message: 'is stale; run `pnpm check errors --write`.',
      }),
    ]);
  });
});
