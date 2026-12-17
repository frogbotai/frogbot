import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { checkPackageBoundaries } from '../../../scripts/check-package-boundaries.mjs';

type Problem = { file: string; rule: string; specifier?: string; field?: string };

const OPTIONAL = ['@payloadcms/translations', '@payloadcms/ui', 'frogbot', 'payload'];

const MANIFEST = {
  name: '@frogbotai/ui',
  peerDependencies: Object.fromEntries(OPTIONAL.map((name) => [name, '1.0.0'])),
  peerDependenciesMeta: Object.fromEntries(OPTIONAL.map((name) => [name, { optional: true }])),
  devDependencies: Object.fromEntries(OPTIONAL.map((name) => [name, '1.0.0'])),
};

let dir: string;

function write(file: string, text: string) {
  mkdirSync(dirname(join(dir, file)), { recursive: true });
  writeFileSync(join(dir, file), text);
}

function check(
  manifest: Record<string, unknown> = MANIFEST,
  gaps: Record<string, Record<string, number>> = {},
) {
  write('packages/ui/package.json', JSON.stringify(manifest));

  return (checkPackageBoundaries({ root: dir, gaps }) as Problem[]).map(
    ({ file, rule, specifier, field }) => ({ file, rule, ...(field ? { field } : { specifier }) }),
  );
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'check-package-boundaries-'));
});

afterEach(() => {
  rmSync(dir, { force: true, recursive: true });
});

describe('checkPackageBoundaries', () => {
  it('passes on this repository', () => {
    expect(checkPackageBoundaries()).toEqual([]);
  });

  it('passes admin code that imports Payload and shared code that imports neither', () => {
    write(
      'packages/ui/src/admin/exports/client.ts',
      "export { useConfig } from '@payloadcms/ui';\nexport { shallowRouteState } from '../utilities/shallowRoute.js';\n",
    );

    write('packages/ui/src/admin/views/Board/index.tsx', "import type { Where } from 'payload';\n");
    write('packages/ui/src/chat/rest/adapter.ts', "import type { FrogBotChat } from 'frogbot';\n");
    write('packages/ui/src/index.ts', "export { Button } from './components/button.js';\n");

    expect(check()).toEqual([]);
  });

  it.each([
    [
      '@payloadcms/ui in chat',
      'packages/ui/src/chat/use-chat.ts',
      "import { useConfig } from '@payloadcms/ui';",
      'ui-shared',
    ],
    [
      'an admin import in the root',
      'packages/ui/src/index.ts',
      "export * from './admin/exports/client.js';",
      'ui-shared',
    ],
    [
      'the admin entry outside admin',
      'packages/ui/src/chat/view.tsx',
      "import { useConfig } from '@frogbotai/ui/admin';",
      'ui-shared',
    ],
    [
      'payload types outside admin',
      'packages/ui/src/chat/view.tsx',
      "import type { Where } from 'payload';",
      'ui-shared',
    ],
    [
      'next outside admin',
      'packages/ui/src/theme/provider.tsx',
      "const { usePathname } = await import('next/navigation');",
      'ui-shared',
    ],
    [
      'next/navigation in an admin view',
      'packages/ui/src/admin/views/Board/index.tsx',
      "import { notFound } from 'next/navigation';",
      'ui-admin-next',
    ],
    [
      '@frogbotai/next in admin',
      'packages/ui/src/admin/elements/Nav/index.tsx',
      "import { RootLayout } from '@frogbotai/next/layouts';",
      'ui-admin-next',
    ],
    [
      'a frogbot value import in chat/rest',
      'packages/ui/src/chat/rest/adapter.ts',
      "import { buildConfig } from 'frogbot';",
      'ui-frogbot',
    ],
    [
      'frogbot types outside chat/rest',
      'packages/ui/src/chat/view.tsx',
      "import type { FrogBotChat } from 'frogbot';",
      'ui-frogbot',
    ],
    [
      '@payloadcms/ui in a plugin',
      'packages/plugins/plugin-api-keys/src/client/ApiKeysManager.tsx',
      "import { Button } from '@payloadcms/ui';",
      'payload-ui',
    ],
  ])('rejects %s', (_name, file, code, rule) => {
    write(file, `${code}\n`);

    expect(check()).toEqual([{ file, rule, specifier: expect.any(String) }]);
  });

  it.each([
    [
      'next in the manifest',
      { ...MANIFEST, peerDependencies: { ...MANIFEST.peerDependencies, next: '15.0.0' } },
      'peerDependencies.next',
    ],
    [
      '@payloadcms/next as a dev dependency',
      {
        ...MANIFEST,
        devDependencies: { ...MANIFEST.devDependencies, '@payloadcms/next': '1.0.0' },
      },
      'devDependencies.@payloadcms/next',
    ],
    [
      '@payloadcms/ui in dependencies',
      { ...MANIFEST, dependencies: { '@payloadcms/ui': '1.0.0' } },
      'dependencies.@payloadcms/ui',
    ],
    [
      'a payload peer without optional: true',
      { ...MANIFEST, peerDependenciesMeta: { ...MANIFEST.peerDependenciesMeta, payload: {} } },
      'peerDependenciesMeta.payload.optional',
    ],
  ])('rejects %s', (_name, manifest, field) => {
    expect(check(manifest)).toEqual([
      { file: 'packages/ui/package.json', rule: 'manifest', field },
    ]);
  });

  describe('payload converters', () => {
    it.each([
      [
        'a request converter',
        "import { toPayloadRequest } from 'frogbot/internal';",
        'toPayloadRequest',
      ],
      [
        'an attach',
        "import { attachRegisteredFrogBot } from 'frogbot/internal';",
        'attachRegisteredFrogBot',
      ],
      [
        'toFrogBotRequest',
        "import { toFrogBotRequest } from 'frogbot/internal';",
        'toFrogBotRequest',
      ],
      [
        'getPayloadConfig',
        "import { getPayloadConfig } from 'frogbot/internal';",
        'getPayloadConfig',
      ],
      [
        'wrapPayloadPlugin',
        "import { wrapPayloadPlugin } from 'frogbot/internal';",
        'wrapPayloadPlugin',
      ],
      [
        'a fromPayload converter',
        "import { fromPayloadFields } from 'frogbot/internal';",
        'fromPayloadFields',
      ],
      [
        'a toPayload converter',
        "import { toPayloadConfig as c } from 'frogbot/internal';",
        'toPayloadConfig',
      ],
      ['req.payload', 'export const f = (req: R) => req.payload.config;', 'req.payload'],
      ['a nested request', 'export const f = (args: A) => args.req.payload;', 'req.payload'],
      [
        'a converted request',
        'export const f = (payloadReq: R) => payloadReq.payload;',
        'payloadReq.payload',
      ],
      ['props.payload', 'export const f = (props: P) => props.payload;', 'props.payload'],
      [
        'destructured from a request',
        'export function f(req: R) {\n  const { payload } = req;\n}',
        'req.payload',
      ],
      ['destructured props', 'export function F({ payload }: ViewProps) {}', 'props.payload'],
      [
        'a namespace import',
        "import * as internal from 'frogbot/internal';\nexport const f = (r: R) => internal.toPayloadRequest(r);",
        'toPayloadRequest',
      ],
      ['a re-export', "export { toPayloadRequest } from 'frogbot/internal';", 'toPayloadRequest'],
      [
        'a dynamic import',
        "export async function f() {\n  const { toPayloadRequest } = await import('frogbot/internal');\n}",
        'toPayloadRequest',
      ],
      ['an element access', "export const f = (req: R) => req['payload'];", 'req.payload'],
      [
        'a request destructured in a parameter',
        'export const hook = ({ req: { payload } }: Args) => payload;',
        'req.payload',
      ],
      [
        'a request destructured in a body',
        'export function f(args: A) {\n  const { req: { payload } } = args;\n}',
        'req.payload',
      ],
      [
        'a require',
        "const { toPayloadRequest } = require('frogbot/internal');\nexport const f = (r: R) => toPayloadRequest(r);",
        'toPayloadRequest',
      ],
      [
        'a required namespace',
        "const internal = require('frogbot/internal');\nexport const f = (r: R) => internal.toPayloadRequest(r);",
        'toPayloadRequest',
      ],
      [
        'a member of an awaited dynamic import',
        "export async function f(r: R) {\n  return (await import('frogbot/internal')).toPayloadRequest(r);\n}",
        'toPayloadRequest',
      ],
      [
        'a dynamic import read in then',
        "export const f = (r: R) => import('frogbot/internal').then((m) => m.toPayloadRequest(r));",
        'toPayloadRequest',
      ],
      [
        'a dynamic import destructured in then',
        "export const f = (r: R) =>\n  import('frogbot/internal').then(({ toPayloadRequest }) => toPayloadRequest(r));",
        'toPayloadRequest',
      ],
      ['req! .payload', 'export const f = (req?: R) => req!.payload.config;', 'req.payload'],
      ['req as .payload', 'export const f = (req: R) => (req as Q).payload.config;', 'req.payload'],
      ['(req).payload', 'export const f = (req: R) => (req).payload.config;', 'req.payload'],
      [
        'props of an FC-typed component',
        'export const View: FC<AdminViewServerProps> = ({ payload }) => payload.config;',
        'props.payload',
      ],
      [
        'props of a React.FC-typed component',
        'export const View: React.FC<ViewProps> = function ({ payload }) {\n  return payload;\n};',
        'props.payload',
      ],
      [
        'props picked from a props type',
        "export function F({ payload }: Pick<ServerProps, 'payload'>) {}",
        'props.payload',
      ],
      [
        'props in an intersection',
        'export function F({ payload }: { id: string } & ServerProps) {}',
        'props.payload',
      ],
    ])('rejects %s in a plugin', (_name, code, specifier) => {
      const file = 'packages/plugins/plugin-x/src/index.ts';

      write(file, `${code}\n`);

      expect(check()).toEqual([{ file, rule: 'payload-converters', specifier }]);
    });

    it.each([
      'templates/blank/src/hooks.ts',
      'templates/blank/src/hooks/useConverter.js',
      'templates/blank/src/Page.jsx',
      'examples/slides/src/collections/Slides.ts',
      'examples/slides/src/seed.mjs',
      'packages/richtext-lexical/src/features/x.ts',
    ])('rejects a converter in %s', (file) => {
      write(file, "import { toPayloadRequest } from 'frogbot/internal';\n");

      expect(check()).toEqual([
        { file, rule: 'payload-converters', specifier: 'toPayloadRequest' },
      ]);
    });

    it('passes the Payload layer, other internal helpers and payload not read from a request', () => {
      const converter = "import { toPayloadRequest } from 'frogbot/internal';\n";

      write('packages/frogbot/src/seams/request.ts', converter);
      write('packages/ui/src/admin/views/List.tsx', converter);
      write('packages/next/src/views.tsx', converter);
      write('packages/db-sqlite/src/index.ts', converter);
      write('packages/storage-s3/src/index.ts', converter);
      write('packages/graphql/src/index.ts', converter);

      write(
        'packages/plugins/plugin-x/src/index.ts',
        "import { cascadeDelete, isInternalCollection } from 'frogbot/internal';\nexport const f = (event: E) => event.payload;\nexport function g({ payload }: Options) {}\nexport async function h() {\n  const { formatCliError } = await import('frogbot/internal');\n}\n",
      );

      expect(check()).toEqual([]);
    });

    it('passes a known gap and fails one that no longer matches', () => {
      const file = 'packages/plugins/plugin-x/src/index.ts';

      write(file, "import { wrapPayloadPlugin } from 'frogbot/internal';\n");

      expect(check(MANIFEST, { [file]: { wrapPayloadPlugin: 1 } })).toEqual([]);
      expect(check(MANIFEST, { [file]: { wrapPayloadPlugin: 1, toPayloadConfig: 1 } })).toEqual([
        { file, rule: 'stale-gap', specifier: 'toPayloadConfig' },
      ]);

      rmSync(join(dir, file));

      expect(
        check(MANIFEST, { 'packages/plugins/gone/src/index.ts': { toPayloadRequest: 1 } }),
      ).toEqual([
        {
          file: 'packages/plugins/gone/src/index.ts',
          rule: 'stale-gap',
          specifier: 'toPayloadRequest',
        },
      ]);
    });

    it('counts the uses a known gap allows, so the list only shrinks', () => {
      const file = 'packages/plugins/plugin-x/src/rsc.tsx';
      const read = 'export const f = (req: R) => req.payload.config;\n';

      write(file, read);

      expect(check(MANIFEST, { [file]: { 'req.payload': 1 } })).toEqual([]);

      write(file, `${read}export const g = (req: R) => req.payload.db;\n`);

      expect(check(MANIFEST, { [file]: { 'req.payload': 1 } })).toEqual([
        { file, rule: 'payload-converters', specifier: 'req.payload' },
      ]);

      write(file, read);

      expect(check(MANIFEST, { [file]: { 'req.payload': 2 } })).toEqual([
        { file, rule: 'stale-gap', specifier: 'req.payload' },
      ]);
    });
  });
});
