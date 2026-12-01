import fs from 'node:fs/promises';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { check } from '../../../../packages/frogbot/src/bin/check.js';
import { loadConfig } from '../../../../packages/frogbot/src/config/load.js';
import { FrogBot } from '../../../../packages/frogbot/src/frogbot.js';
import { writeGeneratedTypes } from '../../../../packages/frogbot/src/typegen/index.js';

const buildURL = new URL('../../../../packages/frogbot/src/config/build.ts', import.meta.url).href;

const PASSED =
  '[frogbot] check passed. Not checked: TypeScript (run your typecheck script) and migrations (run `frogbot migrate:status`).';

type Fixture = { dir: string; typesPath: string };

async function makeFixture(config: string | ((dir: string) => string)): Promise<Fixture> {
  const dir = await mkdtemp(join(tmpdir(), 'frogbot-check-'));
  const configPath = join(dir, 'frogbot.config.ts');

  onTestFinished(() => rm(dir, { recursive: true, force: true }));

  await writeFile(
    configPath,
    `import { buildConfig } from ${JSON.stringify(buildURL)};\n\nexport default buildConfig({\n  secret: 'test-secret',\n  db: { defaultIDType: 'number' } as never,\n${typeof config === 'string' ? config : config(dir)}\n});\n`,
  );

  vi.stubEnv('FROGBOT_CONFIG_PATH', configPath);
  vi.spyOn(process, 'cwd').mockReturnValue(dir);

  return { dir, typesPath: join(dir, 'frogbot-types.ts') };
}

async function writeTypes({ dir }: Fixture): Promise<void> {
  await writeGeneratedTypes(await loadConfig({ cwd: dir, mode: 'runtime' }), dir);
}

const USERS = "  collections: [{ slug: 'users', auth: true, fields: [] }],";

async function runCheck(args: string[] = [], deps: Parameters<typeof check>[1] = {}) {
  const stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
  const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
  const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const writeFileSpy = vi.spyOn(fs, 'writeFile');

  await check(args, deps);

  expect(console.log).toBe(log);

  const exitCode = process.exitCode ?? 0;
  const result = {
    exitCode,
    stderr: error.mock.calls.map((call) => call.join(' ')),
    stdout: [
      ...log.mock.calls.map((call) => call.join(' ')),
      ...stdout.mock.calls.map(([chunk]) => String(chunk).trimEnd()),
    ],
    writes: writeFileSpy.mock.calls.length,
  };

  stdout.mockRestore();
  log.mockRestore();
  error.mockRestore();
  writeFileSpy.mockRestore();

  return result;
}

describe('frogbot check', () => {
  let exitCode: typeof process.exitCode;

  beforeEach(() => {
    exitCode = process.exitCode;
    process.exitCode = undefined;
  });

  afterEach(() => {
    process.exitCode = exitCode;
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('passes a clean config, writing nothing and creating no FrogBot instance', async () => {
    const fixture = await makeFixture(USERS);
    await writeTypes(fixture);
    const init = vi.spyOn(FrogBot.prototype, 'init');

    const result = await runCheck();

    expect(result).toEqual({ exitCode: 0, stderr: [], stdout: [PASSED], writes: 0 });
    expect(init).not.toHaveBeenCalled();
  });

  describe('the installed next', () => {
    async function withNext(fixture: Fixture, version: string) {
      await mkdir(join(fixture.dir, 'node_modules', 'next'), { recursive: true });

      await writeFile(
        join(fixture.dir, 'node_modules', 'next', 'package.json'),
        JSON.stringify({ name: 'next', version }),
      );

      await writeFile(join(fixture.dir, 'pnpm-lock.yaml'), "lockfileVersion: '9.0'\n");
    }

    const registry = vi.fn<typeof fetch>((input, init) => {
      if (!String(input).endsWith('/advisories/bulk')) {
        const versions = ['16.4.2', '16.4.3', '16.4.4', '16.4.5', '16.4.6'];

        return Promise.resolve(
          Response.json({ versions: Object.fromEntries(versions.map((v) => [v, {}])) }),
        );
      }

      const [version] = (JSON.parse(String(init?.body)) as { next: string[] }).next;

      return Promise.resolve(
        Response.json({
          next:
            version === '16.4.2'
              ? [
                  {
                    id: 1,
                    severity: 'moderate',
                    title: 'a',
                    url: 'https://github.com/advisories/1',
                    vulnerable_versions: '>=16.0.0 <=16.4.4',
                  },
                  {
                    id: 2,
                    severity: 'high',
                    title: 'b',
                    url: 'https://github.com/advisories/2',
                    vulnerable_versions: '>=16.0.0 <16.4.6',
                  },
                ]
              : [],
        }),
      );
    });

    it('warns when it has an advisory, naming the version to install, and still passes', async () => {
      const fixture = await makeFixture(USERS);
      await writeTypes(fixture);
      await withNext(fixture, '16.4.2');

      const result = await runCheck([], { fetch: registry });

      expect(result.exitCode).toBe(0);
      expect(result.stderr).toEqual([
        '[frogbot] warning NEXT_ADVISORY package.json: next 16.4.2 has 2 security advisories (1 high, 1 moderate); run `pnpm add next@16.4.6` (no FrogBot release needed)',
      ]);
      expect(result.stdout).toEqual([
        PASSED.replace('check passed.', 'check passed with 1 warning.'),
      ]);
    });

    it('says nothing about advisories when npm cannot be reached', async () => {
      const fixture = await makeFixture(USERS);
      await writeTypes(fixture);
      await withNext(fixture, '16.4.2');

      const offline = vi.fn<typeof fetch>(() => Promise.reject(new TypeError('fetch failed')));
      const result = await runCheck([], { fetch: offline });

      expect(offline).toHaveBeenCalled();
      expect(result).toEqual({ exitCode: 0, stderr: [], stdout: [PASSED], writes: 0 });
    });

    it('says nothing for a next with no advisories', async () => {
      const fixture = await makeFixture(USERS);
      await writeTypes(fixture);
      await withNext(fixture, '16.4.6');

      expect(await runCheck(['--json'], { fetch: registry })).toMatchObject({
        exitCode: 0,
        stdout: ['{"command":"check","success":true}'],
      });
    });
  });

  it('reports an unconfigured model ID as CONFIG_INVALID', async () => {
    await makeFixture(
      `${USERS}\n  ai: { providers: { anthropic: { apiKey: 'sk-test' } } },\n  agents: [{ slug: 'assistant', model: 'openai/gpt-4o-mini', instructions: 'Assist.' }],`,
    );

    const result = await runCheck();

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toEqual([]);
    expect(result.writes).toBe(0);
    expect(result.stderr).toEqual([
      expect.stringMatching(/^\[frogbot\] CONFIG_INVALID .*openai\/gpt-4o-mini/s),
      '[frogbot] 1 issue found',
    ]);
  });

  it('reports a duplicate collection slug as CONFIG_INVALID', async () => {
    await makeFixture(
      "  collections: [{ slug: 'users', auth: true, fields: [] }, { slug: 'posts', fields: [] }, { slug: 'posts', fields: [] }],",
    );

    const result = await runCheck();

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toEqual([
      expect.stringMatching(/^\[frogbot\] CONFIG_INVALID .*posts/s),
      '[frogbot] 1 issue found',
    ]);
  });

  it('reports a bad task cron as INVALID_CRON with its path', async () => {
    await makeFixture(
      `${USERS}\n  jobs: { tasks: [{ slug: 'sendDigest', handler: () => ({ output: {} }), schedule: [{ cron: 'nope', queue: 'default' }] }] },`,
    );

    const result = await runCheck();

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toEqual([
      "[frogbot] INVALID_CRON jobs.tasks.sendDigest.schedule.0.cron: Task 'sendDigest' schedule 0 has an invalid cron expression: 'nope'.",
      '[frogbot] 1 issue found',
    ]);
  });

  it("reports a plugin's config issue by the plugin's code and path", async () => {
    const internalURL = new URL(
      '../../../../packages/frogbot/src/exports/internal.ts',
      import.meta.url,
    ).href;

    await makeFixture(
      `${USERS}\n  plugins: [async () => { const { ConfigIssueError } = await import(${JSON.stringify(internalURL)}); throw new ConfigIssueError({ code: 'IMPORT_EXPORT_HOOKS', path: 'plugins.importExport.overrideImportCollection', message: '[plugin-import-export] Expected 2 afterChange hooks.' }); }],`,
    );

    const result = await runCheck();

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toEqual([
      '[frogbot] IMPORT_EXPORT_HOOKS plugins.importExport.overrideImportCollection: [plugin-import-export] Expected 2 afterChange hooks.',
      '[frogbot] 1 issue found',
    ]);
  });

  it('reports types with one byte changed as TYPES_STALE', async () => {
    const fixture = await makeFixture(USERS);
    await writeTypes(fixture);
    const types = await readFile(fixture.typesPath, 'utf-8');
    await writeFile(fixture.typesPath, types.replace('interface', 'interfacE'));

    const result = await runCheck();

    expect(result).toMatchObject({
      exitCode: 1,
      stderr: [
        '[frogbot] TYPES_STALE frogbot-types.ts: out of date; run `frogbot generate:types`',
        '[frogbot] 1 issue found',
      ],
      writes: 0,
    });
  });

  it('reports a stale import map as IMPORT_MAP_STALE', async () => {
    const fixture = await makeFixture(
      (dir) =>
        `${USERS}\n  admin: { importMap: { importMapFile: ${JSON.stringify(join(dir, 'importMap.js'))} } } as never,`,
    );

    const importMapFile = join(fixture.dir, 'importMap.js');
    await writeFile(importMapFile, 'export const importMap = { stale: true };\n');
    await writeTypes(fixture);

    const result = await runCheck();

    expect(result).toMatchObject({
      exitCode: 1,
      stderr: [
        '[frogbot] IMPORT_MAP_STALE importMap.js: out of date; run `frogbot generate:importmap`',
        '[frogbot] 1 issue found',
      ],
      writes: 0,
    });
    await expect(readFile(importMapFile, 'utf-8')).resolves.toBe(
      'export const importMap = { stale: true };\n',
    );
  });

  it('writes one JSON object to stdout for a broken config, sending logs to stderr', async () => {
    await makeFixture(
      `${USERS}\n  ...(console.log('loading config') ?? {}),\n  jobs: { tasks: [{ slug: 'sendDigest', handler: () => ({ output: {} }), schedule: [{ cron: 'nope', queue: 'default' }] }] },`,
    );

    const result = await runCheck(['--json']);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toEqual(['loading config']);
    expect(result.stdout).toHaveLength(1);
    expect(JSON.parse(result.stdout[0])).toEqual({
      command: 'check',
      success: false,
      error: {
        code: 'CHECK_FAILED',
        message: '1 issue found',
        issues: [
          {
            code: 'INVALID_CRON',
            path: 'jobs.tasks.sendDigest.schedule.0.cron',
            message: "Task 'sendDigest' schedule 0 has an invalid cron expression: 'nope'.",
          },
        ],
      },
    });
  });

  it('writes one JSON object to stdout for a clean config', async () => {
    const fixture = await makeFixture(USERS);
    await writeTypes(fixture);

    const result = await runCheck(['--json']);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toHaveLength(1);
    expect(JSON.parse(result.stdout[0])).toEqual({ command: 'check', success: true });
  });

  describe('MISSING_ICON', () => {
    const ICON_DOCS =
      'https://docs.frogbot.ai/admin/admin-navigation#collection-icons-and-placement';

    const warning = (slug: string) => ({
      code: 'MISSING_ICON',
      path: `collections.${slug}`,
      message: `no admin.icon, so the sidebar shows a folder; pick one: ${ICON_DOCS}`,
    });

    const collections = (...entries: string[]) =>
      `  collections: [{ slug: 'users', auth: true, fields: [] }, ${entries.join(', ')}],`;

    it('warns by slug about a sidebar collection with no icon and still passes', async () => {
      const fixture = await makeFixture(
        collections("{ slug: 'invoices', fields: [] }", "{ slug: 'leads', fields: [] }"),
      );

      await writeTypes(fixture);

      const result = await runCheck();

      expect(result.exitCode).toBe(0);
      expect(result.stderr).toEqual(
        ['invoices', 'leads'].map(
          (slug) => `[frogbot] warning MISSING_ICON collections.${slug}: ${warning(slug).message}`,
        ),
      );
      expect(result.stdout).toEqual([
        PASSED.replace('check passed', 'check passed with 2 warnings'),
      ]);
    });

    it('skips collections with an icon, hidden ones, group: false and auth collections', async () => {
      const fixture = await makeFixture(
        collections(
          "{ slug: 'invoices', admin: { icon: 'receipt' }, fields: [] }",
          "{ slug: 'drafts', admin: { hidden: true }, fields: [] }",
          "{ slug: 'internal', admin: { hidden: () => true }, fields: [] }",
          "{ slug: 'archive', admin: { group: false }, fields: [] }",
          "{ slug: 'members', auth: true, fields: [] }",
        ),
      );

      await writeTypes(fixture);

      const result = await runCheck();

      expect(result).toEqual({ exitCode: 0, stderr: [], stdout: [PASSED], writes: 0 });
    });

    it('carries warnings in --json output with success: true', async () => {
      const fixture = await makeFixture(collections("{ slug: 'invoices', fields: [] }"));
      await writeTypes(fixture);

      const result = await runCheck(['--json']);

      expect(result.exitCode).toBe(0);
      expect(JSON.parse(result.stdout[0])).toEqual({
        command: 'check',
        success: true,
        warnings: [warning('invoices')],
      });
    });

    it('keeps both an error and a warning, and exits 1 for the error', async () => {
      const fixture = await makeFixture(collections("{ slug: 'invoices', fields: [] }"));
      await writeTypes(fixture);
      const types = await readFile(fixture.typesPath, 'utf-8');
      await writeFile(fixture.typesPath, types.replace('interface', 'interfacE'));

      const text = await runCheck();
      const json = await runCheck(['--json']);

      expect(text.exitCode).toBe(1);
      expect(text.stderr).toEqual([
        `[frogbot] warning MISSING_ICON collections.invoices: ${warning('invoices').message}`,
        '[frogbot] TYPES_STALE frogbot-types.ts: out of date; run `frogbot generate:types`',
        '[frogbot] 1 issue found',
      ]);
      expect(JSON.parse(json.stdout[0])).toMatchObject({
        success: false,
        error: { issues: [{ code: 'TYPES_STALE' }] },
        warnings: [warning('invoices')],
      });
    });
  });

  describe('MODEL_DEPRECATED', () => {
    const DOCS = 'https://docs.frogbot.ai/ai/overview#deprecated-models';

    it('warns about a deprecated agent model with its replacement and still passes', async () => {
      const fixture = await makeFixture(
        `${USERS}\n  ai: { providers: { openai: { apiKey: 'sk-test' } } },\n  agents: [{ slug: 'assistant', model: 'openai/gpt-4o-mini', instructions: 'Assist.' }],`,
      );

      await writeTypes(fixture);

      const result = await runCheck(['--json']);

      expect(result.exitCode).toBe(0);
      expect(JSON.parse(result.stdout[0])).toEqual({
        command: 'check',
        success: true,
        warnings: [
          {
            code: 'MODEL_DEPRECATED',
            path: 'agents.assistant.model.default',
            message: `openai/gpt-4o-mini is deprecated by its provider and stops working when they retire it; switch to openai/gpt-5.4-mini. ${DOCS}`,
          },
        ],
      });
    });

    it('stays quiet for an active model', async () => {
      const fixture = await makeFixture(
        `${USERS}\n  ai: { providers: { openai: { apiKey: 'sk-test' } } },\n  agents: [{ slug: 'assistant', model: 'openai/gpt-5.4-mini', instructions: 'Assist.' }],`,
      );

      await writeTypes(fixture);

      expect(await runCheck(['--json'])).toMatchObject({
        exitCode: 0,
        stdout: ['{"command":"check","success":true}'],
      });
    });
  });
});
