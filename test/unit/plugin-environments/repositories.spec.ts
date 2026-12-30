import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  checkEnvironments,
  env,
  hasSetup,
  machineFor,
  trustedHosts,
} from '../../../packages/plugins/plugin-environments/src/config.js';
import { resolveRepositories } from '../../../packages/plugins/plugin-environments/src/repositories.js';
import {
  cloneCommand,
  gitAuthCommand,
} from '../../../packages/plugins/plugin-environments/src/scripts.js';

const web = { url: 'https://github.com/acme/web.git' };
const api = { url: 'https://git.acme.test/products/api.git', directory: 'service' };

describe('repository selection', () => {
  it('resolves child directories, a branch and a custom workdir without modifying the selection', () => {
    const selection = [{ url: 'https://GitHub.com/acme/web.git/', branch: 'release/v2.1' }, api];

    expect(resolveRepositories(selection)).toEqual([
      { ...web, branch: 'release/v2.1', directory: 'web' },
      api,
    ]);
    expect(selection[0]).not.toHaveProperty('directory');
    expect(machineFor({ name: 'multi', repositories: selection }).workdir).toBe('/workspace');
    expect(machineFor({ name: 'multi', repositories: [web], workdir: '/src' }).workdir).toBe(
      '/src',
    );
    expect(hasSetup({ name: 'multi', repositories: [web] })).toBe(true);
    expect(hasSetup({ name: 'blank', repositories: [] })).toBe(false);
    expect(machineFor({ name: 'blank', repositories: [], workdir: '/workspace' }).workdir).toBe(
      '/workspace',
    );
    expect(() => checkEnvironments([{ name: 'multi', repo: web, repositories: [] }])).toThrow(
      'either repo or repositories',
    );
  });

  it('rejects unsafe URLs, branch names and directory names on the server, without returning the input', () => {
    const invalid = [
      ...[
        'http://git.test/a',
        'https://user:secret@git.test/a',
        'https://git.test/a?token=secret',
        'https://git.test/a#secret',
        'https://git.test/',
        'https://git.test/../app',
        'https://git.test/a/./b',
      ].map((url) => ({ url })),
      ...[
        '--upload-pack',
        'feature/../oops',
        '.bad',
        'fix/.hidden',
        'bad.lock/test',
        'x//y',
        'x/',
        'HEAD',
        'x; true',
        '',
      ].map((branch) => ({ ...web, branch })),
      ...[
        '',
        '.',
        '..',
        '.git',
        '../web',
        '/abs',
        'web/app',
        '-x',
        'a\\b',
        'x;id',
        'x'.repeat(256),
      ].map((directory) => ({ ...web, directory })),
      { ...web, extra: 'secret' },
    ];

    for (const repo of invalid) {
      const validate = () => checkEnvironments([{ name: 'multi', repositories: [api, repo] }]);

      expect(validate).toThrow(/Repository 2/);
      expect(validate).not.toThrow(/secret/);
    }

    expect(() => resolveRepositories(null as never)).toThrow('list');
    expect(() => resolveRepositories([null as never])).toThrow('Repository 1');
    expect(() => resolveRepositories([web, { url: 'https://git.acme.test/other/web' }])).toThrow(
      'unique',
    );
    expect(() => resolveRepositories([web, { ...api, directory: 'WEB' }])).toThrow('unique');
  });

  it('checks setup access, including custom hosts and the destinations of scoped credentials', () => {
    const offline = { name: 'multi', network: { setup: 'none' as const } };
    const limited = {
      name: 'multi',
      network: { setup: [...trustedHosts] },
      repositories: [web, api],
    };

    expect(() => checkEnvironments([{ ...offline, repositories: [] }])).not.toThrow();
    expect(() => checkEnvironments([{ ...offline, repositories: [web] }])).toThrow(
      'network access during setup',
    );
    expect(() => checkEnvironments([limited])).toThrow(
      'Repository 2 needs access to git.acme.test',
    );
    expect(() =>
      checkEnvironments([{ ...limited, network: { setup: [...trustedHosts, 'git.acme.test'] } }]),
    ).not.toThrow();
    expect(() =>
      checkEnvironments([
        { ...limited, network: { setup: [...trustedHosts, { host: '*.acme.test' }] } },
      ]),
    ).not.toThrow();
    expect(() =>
      checkEnvironments([
        { ...limited, credentials: { GL: { from: env('GL'), hosts: ['git.acme.test'] } } },
      ]),
    ).not.toThrow();
  });

  it('rejects ambiguous authentication on a later host and reserves the derived credential names', () => {
    const credentials = {
      FIRST: { from: env('A'), hosts: ['*.acme.test'] },
      SECOND: { from: env('B'), hosts: ['git.acme.test:443'] },
    };

    expect(() =>
      checkEnvironments([{ name: 'multi', repositories: [web, api], credentials }]),
    ).toThrow('both cover');
    expect(() =>
      checkEnvironments([{ name: 'multi', env: { FROGBOT_GIT_BASIC_2: 'abc' } }]),
    ).toThrow('plugin sets it');
  });
});

function localGit() {
  const home = mkdtempSync(join(tmpdir(), 'frogbot-checkout-'));
  const cwd = join(home, 'work');

  mkdirSync(cwd);

  const run = (file: string, ...args: string[]) =>
    execFileSync(file, args, {
      cwd,
      env: {
        NODE_ENV: 'test',
        PATH: process.env.PATH,
        HOME: home,
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_ALLOW_PROTOCOL: 'file',
        GIT_TERMINAL_PROMPT: '0',
        FROGBOT_GIT_BASIC: 'github-placeholder',
        FROGBOT_GIT_BASIC_2: 'gitlab-placeholder',
      },
      encoding: 'utf8',
      stdio: 'pipe',
    }).trim();

  const git = (...args: string[]) => run('git', ...args);
  const shell = (command: string) => run('sh', '-c', command);
  const fixture = (url: string, name: string) => {
    const remote = join(home, name);
    git('init', '--bare', '-q', remote);
    git('config', '--global', `url.${pathToFileURL(remote).href}.insteadOf`, url);
  };

  return {
    git,
    shell,
    cwd,
    fixture,
    cleanup: () => rmSync(home, { recursive: true, force: true }),
  };
}

describe('multi-repository git commands', () => {
  it('keeps a single repo at the working root and checks its origin on retry', ({
    onTestFinished,
  }) => {
    const { git, shell, cwd, fixture, cleanup } = localGit();

    onTestFinished(cleanup);
    fixture(web.url, 'single');
    shell(cloneCommand(web));
    writeFileSync(join(cwd, 'local.txt'), 'unpushed');
    shell(cloneCommand(web));

    expect(git('config', '--local', 'remote.origin.url')).toBe(web.url);
    expect(readFileSync(join(cwd, 'local.txt'), 'utf8')).toBe('unpushed');

    git('remote', 'set-url', 'origin', api.url);

    expect(() => shell(cloneCommand(web))).toThrow('origin does not match');
  });

  it('retries after a partial clone without discarding local work, and refuses a changed origin or symlink', ({
    onTestFinished,
  }) => {
    const { git, shell, cwd, fixture, cleanup } = localGit();

    onTestFinished(cleanup);
    fixture(web.url, 'one');

    const command = resolveRepositories([web, api]).map(cloneCommand).join(' && ');

    expect(() => shell(command)).toThrow();
    expect(git('-C', 'web', 'config', '--local', 'remote.origin.url')).toBe(web.url);

    writeFileSync(join(cwd, 'web', 'work.txt'), 'user changes');
    fixture(api.url, 'two');
    shell(command);

    expect(git('-C', 'service', 'config', '--local', 'remote.origin.url')).toBe(api.url);
    expect(readFileSync(join(cwd, 'web', 'work.txt'), 'utf8')).toBe('user changes');

    git('-C', 'service', 'remote', 'set-url', 'origin', 'https://git.acme.test/not-ours.git');

    expect(() => shell(command)).toThrow('origin does not match');
    expect(git('-C', 'service', 'config', '--local', 'remote.origin.url')).toBe(
      'https://git.acme.test/not-ours.git',
    );

    symlinkSync(join(cwd, 'web'), join(cwd, 'linked'), 'dir');

    expect(() => shell(cloneCommand({ ...web, directory: 'linked' }))).toThrow('symlink');
  });

  it('sets a placeholder only for matching paths, including GitLab subgroups, on each boot', ({
    onTestFinished,
  }) => {
    const { git, shell, cleanup } = localGit();
    onTestFinished(cleanup);

    const [one, two] = resolveRepositories([web, api]);
    const command = [gitAuthCommand(one), gitAuthCommand(two, 'FROGBOT_GIT_BASIC_2')].join(' && ');
    const header = (url: string) => git('config', '--get-urlmatch', 'http.extraHeader', url);

    shell(command);
    shell(command);

    expect(header(web.url)).toBe('Authorization: Basic github-placeholder');
    expect(header(`${api.url}/info/refs`)).toBe('Authorization: Basic gitlab-placeholder');
    expect(() => header('https://github.com/acme/web.git-other')).toThrow();
    expect(() => header('https://git.acme.test/other/api.git')).toThrow();
    expect(() => header('https://elsewhere.test/products/api.git')).toThrow();
  });
});
