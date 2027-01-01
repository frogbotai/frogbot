import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { PieceInstance } from 'frogbot/pieces';
import { describe, expect, it } from 'vitest';

import {
  checkEnvironments,
  env,
  GIT_CREDENTIAL,
  machineFor,
  trustedHosts,
} from '../../../packages/plugins/plugin-environments/src/config.js';
import {
  cloneCommand,
  gitAuthCommand,
  gitAuthorCommand,
  masker,
} from '../../../packages/plugins/plugin-environments/src/scripts.js';
import type { Environment } from '../../../packages/plugins/plugin-environments/src/types.js';

const github = { piece: 'github', slug: 'github' } as PieceInstance;

const check = (
  environments: Environment[],
  agents: { slug: string; environment?: unknown }[] = [],
) => checkEnvironments(environments, agents as never);

describe('checkEnvironments', () => {
  it('accepts the network example from the docs', () => {
    expect(trustedHosts).toContain('api.github.com');
    expect(() =>
      check([
        {
          name: 'docs-example',
          network: {
            setup: 'open',
            agent: [
              ...trustedHosts,
              { host: 'api.github.com', methods: 'get', paths: ['/repos/acme/'] },
              {
                host: 'gitlab.example.com',
                methods: 'get-post',
                git: { pushRefs: ['refs/heads/agent/*'] },
              },
            ],
          },
        },
      ]),
    ).not.toThrow();
  });

  it('refuses two environments with one name', () => {
    expect(() => check([{ name: 'web' }, { name: 'web' }])).toThrow(
      "Two environments are named 'web'.",
    );
  });

  it.each([
    'GIT_DIR',
    'LD_PRELOAD',
    'DYLD_LIBRARY_PATH',
    'HTTPS_PROXY',
    'no_proxy',
    'NODE_EXTRA_CA_CERTS',
  ])('refuses the reserved env var %s, naming it', (key) => {
    expect(() => check([{ name: 'web', env: { [key]: 'x' } }])).toThrow(`can't set '${key}'`);
  });

  it('refuses a reserved credential name, a name in env and credentials, and the git name', () => {
    expect(() =>
      check([
        { name: 'web', credentials: { GIT_TOKEN: { from: env('T'), hosts: ['github.com'] } } },
      ]),
    ).toThrow("can't set 'GIT_TOKEN' in `credentials`");
    expect(() =>
      check([
        {
          name: 'web',
          env: { TOKEN: 'plain' },
          credentials: { TOKEN: { from: env('T'), hosts: ['github.com'] } },
        },
      ]),
    ).toThrow('`TOKEN` is in both `machine.env` and `machine.credentials`.');
    expect(() =>
      check([
        {
          name: 'web',
          credentials: { [GIT_CREDENTIAL]: { from: env('T'), hosts: ['github.com'] } },
        },
      ]),
    ).toThrow('the plugin sets it');
  });

  it('refuses GET only on a git host, in either network', () => {
    const rule = {
      host: 'github.com',
      methods: 'get' as const,
      git: { pushRefs: ['refs/heads/agent/*'] },
    };

    expect(() => check([{ name: 'web', network: { agent: [rule] } }])).toThrow(
      'git fetch and push need POST',
    );
    expect(() => check([{ name: 'web', network: { setup: [rule] } }])).toThrow(
      'git fetch and push need POST',
    );
  });

  it('refuses a credential without a source, a bad repo URL, and unknown options', () => {
    expect(() =>
      check([{ name: 'web', credentials: { TOKEN: { hosts: ['github.com'] } as never } }]),
    ).toThrow("credential 'TOKEN' needs `from`");
    expect(() =>
      check([{ name: 'web', repo: { url: 'https://me:pw@github.com/acme/app.git' } }]),
    ).toThrow('no user or password');
    expect(() => check([{ name: 'web', repo: { url: 'git@github.com:acme/app.git' } }])).toThrow(
      'must be an https URL',
    );
    expect(() => check([{ name: 'web', scripts: { maintenance: 'x' } as never }])).toThrow(
      'scripts take setup, start',
    );
    expect(() => check([{ name: 'web', adapter: 'smolvm' } as never])).toThrow(
      "has no option 'adapter'",
    );
  });

  it("refuses an agent that names an environment that isn't defined, and passes a function", () => {
    expect(() => check([{ name: 'web' }], [{ slug: 'coder', environment: 'nod-web' }])).toThrow(
      "Agent 'coder' names the environment 'nod-web', which isn't defined. Defined: web.",
    );
    expect(() =>
      check(
        [{ name: 'web' }],
        [{ slug: 'coder', environment: () => 'anything' }, { slug: 'writer' }],
      ),
    ).not.toThrow();
  });

  it('refuses an env() name that is not an env var name', () => {
    expect(() => env('NPM TOKEN')).toThrow('env() needs an env var name');
  });
});

describe('machineFor', () => {
  it('maps an environment to FrogBot machine fields, with the trusted hosts by default', () => {
    expect(
      machineFor({
        name: 'web',
        image: 'node:22',
        size: { cpus: 2, memoryMb: 4096, diskGb: 20 },
        env: { NODE_ENV: 'development' },
        workdir: '/app',
        credentials: {
          NPM_TOKEN: { from: env('NPM_TOKEN'), hosts: ['registry.npmjs.org'], inVm: true },
        },
        scripts: { setup: 'pnpm install' },
      }),
    ).toEqual({
      image: 'node:22',
      size: { cpus: 2, memoryMb: 4096, diskGb: 20 },
      env: { NODE_ENV: 'development' },
      workdir: '/app',
      network: [...trustedHosts],
      credentials: { NPM_TOKEN: { hosts: ['registry.npmjs.org'], inVm: true } },
    });
  });

  it("declares the git credential on the repo's host, from the credential that covers it", () => {
    const machine = machineFor({
      name: 'web',
      network: { agent: 'none' },
      credentials: { GITHUB_TOKEN: { from: github, hosts: ['*.github.com', 'github.com'] } },
      repo: { url: 'https://github.com/acme/app.git' },
    });

    expect(machine.network).toBe('none');
    expect(machine.credentials).toEqual({
      GITHUB_TOKEN: { hosts: ['*.github.com', 'github.com'] },
      [GIT_CREDENTIAL]: { hosts: ['github.com'] },
    });
    expect(
      machineFor({ name: 'web', repo: { url: 'https://github.com/acme/app.git' } }).credentials,
    ).toBeUndefined();
  });
});

describe('git commands', () => {
  it('clones into the working directory, and skips an earlier clone', () => {
    expect(cloneCommand({ url: 'https://github.com/acme/app.git', branch: 'main' })).toBe(
      "test -e .git || git clone --branch 'main' -- 'https://github.com/acme/app.git' .",
    );
    expect(cloneCommand({ url: "https://github.com/acme/it's.git" })).toBe(
      "test -e .git || git clone -- 'https://github.com/acme/it'\\''s.git' .",
    );
  });

  it('sends the placeholder as Basic auth to the repo origin only, for every git command', () => {
    expect(gitAuthCommand({ url: 'https://github.com/acme/app.git' })).toBe(
      `git config --global --replace-all 'http.https://github.com/.extraHeader' "Authorization: Basic $FROGBOT_GIT_BASIC"`,
    );
  });
});

describe('a repo', () => {
  const repo = { url: 'https://github.com/acme/app.git' };

  it('is cloned into /workspace when no workdir is set', () => {
    expect(machineFor({ name: 'web', repo }).workdir).toBe('/workspace');
    expect(machineFor({ name: 'web', repo, workdir: '/app' }).workdir).toBe('/app');
    expect(machineFor({ name: 'web' }).workdir).toBeUndefined();
  });

  it('refuses two credentials for its host', () => {
    const credentials = {
      ONE: { from: env('ONE'), hosts: ['github.com'] },
      TWO: { from: env('TWO'), hosts: ['github.com'] },
    };

    expect(() => checkEnvironments([{ name: 'web', repo, credentials }])).toThrow(
      "'ONE' and 'TWO' both cover the repo's host",
    );
  });
});

describe("a repo's author", () => {
  const url = 'https://github.com/acme/app.git';
  const committer = (repo: Parameters<typeof gitAuthorCommand>[0]) => {
    const home = mkdtempSync(join(tmpdir(), 'git-author-'));
    const script = `cd "$HOME" && ${gitAuthorCommand(repo)} && git init -q . && git commit -q --allow-empty --no-gpg-sign -m x && git log -1 --format='%an <%ae>'`;

    try {
      return execFileSync('bash', ['-c', script], {
        env: { NODE_ENV: 'test', PATH: process.env.PATH, HOME: home, GIT_CONFIG_NOSYSTEM: '1' },
        encoding: 'utf8',
      }).trim();
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  };

  it('is FrogBot unless the environment names one, so the first commit works', () => {
    expect(committer({ url })).toBe('FrogBot <noreply@frogbot.ai>');
    expect(committer({ url, author: { name: "Bo O'Neil $(id)", email: 'bo@acme.com' } })).toBe(
      "Bo O'Neil $(id) <bo@acme.com>",
    );
  });

  it('needs a name and an email', () => {
    for (const author of [{ name: 'Bo' }, { name: 'Bo', email: ' ' }, 'Bo', null]) {
      expect(() =>
        checkEnvironments([{ name: 'web', repo: { url, author: author as never } }]),
      ).toThrow('`repo.author` must be { name, email }');
    }
  });
});

describe('masker', () => {
  it('hides each value and its base64 form', () => {
    const mask = masker({ TOKEN: 'ghp_secret', [GIT_CREDENTIAL]: 'eC1hY2Nlc3M=' });
    const encoded = Buffer.from('ghp_secret').toString('base64');

    expect(mask(`token ghp_secret, b64 ${encoded}, basic eC1hY2Nlc3M=`)).toBe(
      'token ***, b64 ***, basic ***',
    );
  });
});
