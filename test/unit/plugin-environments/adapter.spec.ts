import { execFileSync } from 'node:child_process';

import { type FrogBot, frogbotError } from 'frogbot';
import type { PieceInstance } from 'frogbot/pieces';
import type { VM, VMAdapter, VMDriver } from 'frogbot/vm';
import { describe, expect, it } from 'vitest';

import { environmentsAdapter } from '../../../packages/plugins/plugin-environments/src/adapter.js';
import {
  checkEnvironments,
  env,
  machineFor,
} from '../../../packages/plugins/plugin-environments/src/config.js';
import {
  gitAuthCommand,
  masker,
  runStep,
} from '../../../packages/plugins/plugin-environments/src/scripts.js';
import type { Environment } from '../../../packages/plugins/plugin-environments/src/types.js';

const forge = { piece: 'forge', slug: 'forge' } as unknown as PieceInstance;

function driverPrinting(...reads: string[]): VMDriver {
  const encoder = new TextEncoder();
  let index = 0;
  let offset = 0;

  return {
    exec: {
      list: () => Promise.resolve([]),
      start: () => Promise.resolve(),
      read: () => {
        const data = encoder.encode(reads[index] ?? '');
        const chunk = { offset, stream: 'stderr' as const, data };

        index += 1;
        offset += data.length;

        return Promise.resolve({
          chunks: [chunk],
          next: offset,
          ...(index >= reads.length ? { exit: { code: 1 } } : {}),
        });
      },
    },
  } as unknown as VMDriver;
}

function stubApp({
  auth = { accessToken: 'linked-token' },
  requests = [],
  vm = {},
}: { auth?: unknown; requests?: unknown[]; vm?: Partial<VM> } = {}) {
  const rows: Record<string, unknown>[] = [];
  const matching = (where: { vm: { equals: string } }) =>
    rows.filter((row) => row.vm === where.vm.equals);

  return {
    vm: {
      get: () => Promise.resolve({ owner: null, environment: 'web', machine: {}, ...vm }),
      inspect: () => Promise.resolve({}),
    },
    createRequest: (req: unknown) => {
      requests.push(req);

      return Promise.resolve({ req });
    },
    connections: { resolve: () => Promise.resolve(auth) },
    find: ({ where }: { where: { vm: { equals: string } } }) =>
      Promise.resolve({ docs: matching(where) }),
    create: ({ data }: { data: Record<string, unknown> }) => {
      rows.push({ id: String(rows.length + 1), ...data });

      return Promise.resolve({});
    },
    update: ({ data, id }: { data: Record<string, unknown>; id: string }) => {
      Object.assign(
        rows.find((row) => row.id === id)!,
        data,
      );

      return Promise.resolve({});
    },
    delete: () => Promise.resolve({}),
  } as unknown as FrogBot;
}

function innerThrowing(message: (values: Record<string, string>) => string): VMAdapter {
  return {
    name: 'inner',
    capabilities: { pause: 'memory' },
    start: ({ credentials }: { credentials: Record<string, string> }) =>
      Promise.reject(new Error(message(credentials))),
    resume: ({ credentials }: { credentials: Record<string, string> }) =>
      Promise.reject(new Error(message(credentials))),
  } as unknown as VMAdapter;
}

const withServerToken = (environment: Partial<Environment> = {}) =>
  new Map<string, Environment>([
    [
      'web',
      {
        name: 'web',
        credentials: { TOKEN: { from: env('ADAPTER_SPEC_TOKEN'), hosts: ['example.com'] } },
        ...environment,
      },
    ],
  ]);

const declared = { vm: { machine: { credentials: { TOKEN: { hosts: ['example.com'] } } } } };

describe('environmentsAdapter', () => {
  it('masks a multi-line env() value whose lines arrive in two reads', async () => {
    const KEY = 'line-one-of-secret-AAAAAAAAAAAA\nline-two-of-secret-BBBBBBBBBBBB';
    const [first, second] = KEY.split('\n');

    const failure = await runStep({
      command: 'setup',
      driver: driverPrinting(`key: ${first}\n`, `${second}\n`),
      kind: 'setup',
      mask: masker({ DEPLOY_KEY: KEY }),
    }).catch((error: Error) => error);

    expect((failure as Error).message).not.toContain('line-one-of-secret');
    expect((failure as Error).message).not.toContain('line-two-of-secret');
  });

  it('passes git the repo origin as data, never running it as shell code', () => {
    const url = 'https://a$(pwd)b.example.com/acme/app.git';
    const environment: Environment = {
      name: 'web',
      credentials: { TOKEN: { from: env('T'), hosts: ['*.example.com'] } },
      repo: { url },
      workdir: '/app',
    };

    expect(() => checkEnvironments([environment])).not.toThrow();

    const command = gitAuthCommand(environment.repo!);
    const args = execFileSync('bash', ['-c', `git() { printf '%s\\n' "$@"; }; ${command}`], {
      env: { ...process.env, FROGBOT_GIT_BASIC: 'placeholder' },
      encoding: 'utf8',
    }).split('\n');

    expect(args).toContain('http.https://a$(pwd)b.example.com/.extraHeader');
    expect(args).toContain('Authorization: Basic placeholder');
  });

  it("masks the values in the inner adapter's start error, for an environment without scripts", async () => {
    process.env.ADAPTER_SPEC_TOKEN = 'adapter-spec-secret-1234';

    const adapter = environmentsAdapter({
      adapter: innerThrowing((values) => `backend refused ${JSON.stringify(values)}`),
      environments: withServerToken(),
    });

    await adapter.init?.({ frogbot: stubApp(declared) });

    const failure = await adapter
      .start({ vmId: 'v', binding: {}, credentials: {} })
      .catch((error: Error) => error);

    delete process.env.ADAPTER_SPEC_TOKEN;

    expect((failure as Error).message).toContain('backend refused');
    expect((failure as Error).message).not.toContain('adapter-spec-secret-1234');
  });

  it("masks the values in the inner adapter's resume error", async () => {
    process.env.ADAPTER_SPEC_TOKEN = 'adapter-spec-secret-5678';

    const adapter = environmentsAdapter({
      adapter: innerThrowing((values) => `backend refused ${JSON.stringify(values)}`),
      environments: withServerToken({ scripts: { setup: 'pnpm install' } }),
    });

    await adapter.init?.({ frogbot: stubApp(declared) });

    const failure = await adapter.resume!({ vmId: 'v', binding: {}, credentials: {} }).catch(
      (error: Error) => error,
    );

    delete process.env.ADAPTER_SPEC_TOKEN;

    expect((failure as Error).message).toContain('backend refused');
    expect((failure as Error).message).not.toContain('adapter-spec-secret-5678');
  });

  it('sends a plain token or `accessToken`, and refuses any other linked account by name', async () => {
    let sent: Record<string, string> = {};
    const inner = {
      name: 'inner',
      capabilities: { pause: false },
      start: ({ credentials }: { credentials: Record<string, string> }) => {
        sent = credentials;

        return Promise.resolve();
      },
    } as unknown as VMAdapter;

    const environments = new Map<string, Environment>([
      ['web', { name: 'web', credentials: { TOKEN: { from: forge, hosts: ['example.com'] } } }],
    ]);

    const startWith = async (auth: unknown) => {
      const adapter = environmentsAdapter({ adapter: inner, environments });

      await adapter.init?.({ frogbot: stubApp({ auth, ...declared }) });
      await adapter.start({ vmId: 'v', binding: {}, credentials: {} });

      return sent.TOKEN;
    };

    expect(await startWith('plain-token')).toBe('plain-token');
    expect(await startWith({ accessToken: 'oauth-token', refreshToken: 'r' })).toBe('oauth-token');
    await expect(startWith({ baseUrl: 'https://forge.example.com' })).rejects.toMatchObject({
      code: 'vm.invalid',
      message: expect.stringContaining("'TOKEN'"),
    });
  });

  it('passes a vm.running refusal from start({ network }) through, leaving the VM running and not failed', async () => {
    const events: string[] = [];
    const inner = {
      name: 'inner',
      capabilities: { pause: false },
      inspect: () => Promise.resolve({ state: 'running' }),
      start: ({ network }: { network?: unknown }) =>
        network === undefined
          ? Promise.resolve()
          : Promise.reject(frogbotError('vm.running', 'Stop the machine to change its network.')),
      stop: () => {
        events.push('stop');

        return Promise.resolve();
      },
      connect: () =>
        Promise.resolve({
          exec: { list: () => Promise.resolve([]) },
          close: () => Promise.resolve(),
        }),
    } as unknown as VMAdapter;

    const adapter = environmentsAdapter({
      adapter: inner,
      environments: new Map([['web', { name: 'web', scripts: { setup: 'pnpm install' } }]]),
    });

    await adapter.init?.({ frogbot: stubApp() });

    const failure = await adapter
      .start({ vmId: 'v', binding: {}, credentials: {}, network: ['example.com'] })
      .catch((error: Error & { code?: string }) => error);

    expect((failure as { code?: string }).code).toBe('vm.running');
    expect(events).not.toContain('stop');
    expect((await adapter.inspect({ vmId: 'v', binding: {} })).state).toBe('running');
  });

  it('finishes every checkout before setup and rotates per-host Git credentials on each cold start', async () => {
    let token = 'first-github-token';
    const labToken = 'private-gitlab-token';
    const github = 'https://github.com/acme/web.git';
    const gitlab = 'https://git.acme.test/team/service.git';
    const setup = 'cd web && pnpm install';
    const environment: Environment = {
      name: 'web',
      repositories: [
        { url: github, branch: 'release/2' },
        { url: gitlab, directory: 'api' },
        { url: 'https://github.com/acme/ui.git' },
        { url: 'https://public.test/tools.git' },
      ],
      scripts: { setup },
      credentials: {
        GH: { hosts: ['github.com'], from: { resolve: () => token } },
        GL: { hosts: ['*.acme.test'], from: { resolve: () => labToken } },
      },
    };

    const machine = machineFor(environment);
    const commands: string[] = [];
    const starts: Record<string, string>[] = [];
    const inner = {
      name: 'inner',
      capabilities: { pause: false },
      inspect: () => Promise.resolve({ state: 'stopped' }),
      start: ({ credentials }: { credentials: Record<string, string> }) => {
        starts.push(credentials);

        return Promise.resolve();
      },
      connect: () =>
        Promise.resolve({
          exec: {
            list: () => Promise.resolve([]),
            start: ({ command }: { command: string }) => {
              commands.push(command);

              return Promise.resolve();
            },
            read: () => Promise.resolve({ chunks: [], next: 0, exit: { code: 0 } }),
          },
          close: () => Promise.resolve(),
        }),
    } as unknown as VMAdapter;

    const adapter = environmentsAdapter({
      adapter: inner,
      environments: checkEnvironments([environment]),
    });

    const start = () => adapter.start({ vmId: 'vm', binding: {}, credentials: {} });
    const basic = (value: string) => Buffer.from(`x-access-token:${value}`).toString('base64');

    await adapter.init?.({ frogbot: stubApp({ vm: { machine } }) });
    await start();

    expect(machine.credentials).toEqual({
      GH: { hosts: ['github.com'] },
      GL: { hosts: ['*.acme.test'] },
      FROGBOT_GIT_BASIC: { hosts: ['github.com'] },
      FROGBOT_GIT_BASIC_2: { hosts: ['git.acme.test'] },
    });
    expect(starts[0]).toMatchObject({
      FROGBOT_GIT_BASIC: basic(token),
      FROGBOT_GIT_BASIC_2: basic(labToken),
    });

    const [auth, clone] = commands;

    expect(auth).toContain(
      `'http.${github}.extraHeader' "Authorization: Basic $FROGBOT_GIT_BASIC"`,
    );
    expect(auth).toContain(
      `'http.${gitlab}.extraHeader' "Authorization: Basic $FROGBOT_GIT_BASIC_2"`,
    );
    expect(auth).not.toContain('public.test');
    expect(clone).toContain(`git clone --branch 'release/2' -- '${github}' 'web'`);
    expect(clone).toContain(`git clone -- '${gitlab}' 'api'`);
    expect(clone.match(/git clone /g)).toHaveLength(4);
    expect(commands).toEqual([auth, clone, setup, auth]);

    for (const value of Object.values(starts[0])) expect(commands.join(' ')).not.toContain(value);

    token = 'rotated-token';
    await start();

    expect(starts.at(-1)).toMatchObject({
      FROGBOT_GIT_BASIC: basic(token),
      FROGBOT_GIT_BASIC_2: basic(labToken),
    });
    expect(commands).toEqual([auth, clone, setup, auth, auth]);
  });

  it.each([false, true])(
    'joins an earlier setup without stopping the VM or repeating checkouts (has repository = %s)',
    async (hasRepo) => {
      const events: string[] = [];
      let polls = 0;
      const inner = {
        name: 'inner',
        capabilities: { pause: false },
        inspect: () => Promise.resolve({ state: 'running' }),
        start: () => {
          events.push('start');

          return Promise.resolve();
        },
        stop: () => {
          events.push('stop');

          return Promise.resolve();
        },
        connect: () =>
          Promise.resolve({
            files: {
              stat: () => Promise.resolve(null),
              mkdir: () => Promise.resolve(),
              write: () => Promise.resolve(),
            },
            exec: {
              list: () =>
                Promise.resolve(
                  ++polls === 1
                    ? [{ execId: 'frogbot-environment-setup-earlier', running: true }]
                    : [],
                ),
              start: ({ execId }: { execId: string }) => {
                events.push(`exec ${execId}`);

                return Promise.resolve();
              },
              read: ({ execId }: { execId: string }) => {
                events.push(`read ${execId}`);

                return Promise.resolve({ chunks: [], next: 0, exit: { code: 0 } });
              },
            },
            close: () => Promise.resolve(),
          }),
      } as unknown as VMAdapter;

      const restarted = environmentsAdapter({
        adapter: inner,
        environments: new Map([
          [
            'web',
            {
              name: 'web',
              repositories: hasRepo ? [{ url: 'https://github.com/acme/web.git' }] : [],
              scripts: { setup: 'pnpm install' },
            },
          ],
        ]),
      });

      await restarted.init?.({ frogbot: stubApp() });
      await restarted.start({ vmId: 'v', binding: {}, credentials: {} });

      const joined = events.indexOf('read frogbot-environment-setup-earlier');

      expect(joined).toBeGreaterThanOrEqual(0);
      expect(events.slice(0, joined)).not.toContain('stop');
      expect(events.filter((event) => event.startsWith('exec '))).toEqual(
        hasRepo ? [expect.stringMatching(/^exec frogbot-environment-git-/)] : [],
      );
    },
  );
});
