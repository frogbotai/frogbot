import type { AgentConfig, FrogBotConfig, FrogBotRequest } from 'frogbot';
import { describe, expect, it, vi } from 'vitest';

import type { RoleResolver } from '../../../packages/plugins/plugin-roles/src/index.js';
import {
  allow,
  getRoles,
  hasRole,
  rolesOf,
  rolesPlugin,
} from '../../../packages/plugins/plugin-roles/src/index.js';

type AgentAccessArgs = Parameters<NonNullable<AgentConfig['access']>>[0];

function config(extra: Partial<FrogBotConfig> = {}): FrogBotConfig {
  return {
    secret: 'test',
    db: {} as never,
    collections: [
      { slug: 'users', auth: true, fields: [] },
      { slug: 'ledgers', access: { read: allow('finance') }, fields: [] },
    ],
    ...extra,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });

  return { promise, resolve };
}

async function requestFactory(resolveRoles?: RoleResolver, extra: Partial<FrogBotConfig> = {}) {
  const sanitized = await rolesPlugin({ roles: ['finance', 'member'], resolveRoles })(
    config(extra),
  );

  return {
    sanitized,
    request: (user: object | null) =>
      ({ user, frogbot: { config: sanitized } }) as unknown as FrogBotRequest,
  };
}

function agentArgs(req: FrogBotRequest): AgentAccessArgs {
  return { req, agent: {} as AgentAccessArgs['agent'] };
}

describe('default resolver', () => {
  it('reads req.user.roles without a promise or a query', async () => {
    const find = vi.fn();
    const { sanitized } = await requestFactory();
    const req = {
      user: { id: 'u1', roles: ['finance'] },
      frogbot: { config: sanitized, find },
    } as unknown as FrogBotRequest;

    expect(rolesOf(req)).toEqual(['finance']);
    expect(hasRole(req, 'finance')).toBe(true);
    await expect(getRoles(req)).resolves.toEqual(['finance']);
    await expect(getRoles({ user: null } as FrogBotRequest)).resolves.toEqual([]);
    expect(find).not.toHaveBeenCalled();
  });
});

describe('async resolver', () => {
  it('guards collection access', async () => {
    const { sanitized, request } = await requestFactory((req) =>
      Promise.resolve((req.user as { id: string }).id === 'f' ? ['finance'] : ['member']),
    );

    const read = sanitized.collections.find(({ slug }) => slug === 'ledgers')!.access!.read!;

    await expect(read({ req: request({ id: 'f' }) } as never)).resolves.toBe(true);
    await expect(read({ req: request({ id: 'm' }) } as never)).resolves.toBe(false);
  });

  it('runs once per user object, across child requests and concurrent callers', async () => {
    const gate = deferred<string[]>();
    const resolveRoles = vi.fn(() => gate.promise);
    const { request } = await requestFactory(resolveRoles);
    const user = { id: 'u1' };
    const turn = request(user);
    const child = request(user);
    const pending = [getRoles(turn), getRoles(child), getRoles(turn)];
    gate.resolve(['finance']);

    expect(await Promise.all(pending)).toEqual([['finance'], ['finance'], ['finance']]);
    expect(resolveRoles).toHaveBeenCalledTimes(1);
  });

  it('never shares a result across users', async () => {
    const resolveRoles = vi.fn((req: FrogBotRequest) =>
      Promise.resolve((req.user as { id: string }).id === 'a' ? ['finance'] : []),
    );

    const { request } = await requestFactory(resolveRoles);

    expect(await getRoles(request({ id: 'a' }))).toEqual(['finance']);
    expect(await getRoles(request({ id: 'b' }))).toEqual([]);
    expect(await getRoles(request({ id: 'a' }))).toEqual(['finance']);
    expect(resolveRoles).toHaveBeenCalledTimes(3);
  });

  it('denies on a rejection, and retries the lookup on the next check', async () => {
    const resolveRoles = vi
      .fn<RoleResolver>()
      .mockRejectedValueOnce(new Error('directory down'))
      .mockResolvedValue(['finance']);

    const { sanitized, request } = await requestFactory(resolveRoles);
    const read = sanitized.collections.find(({ slug }) => slug === 'ledgers')!.access!.read!;
    const req = request({ id: 'u1' });

    await expect(read({ req } as never)).resolves.toBe(false);
    await expect(read({ req } as never)).resolves.toBe(true);
    await expect(getRoles(req)).resolves.toEqual(['finance']);
    expect(resolveRoles).toHaveBeenCalledTimes(2);
  });

  it('shares one rejection between concurrent callers, and getRoles rejects', async () => {
    const gate = deferred<string[]>();
    const resolveRoles = vi.fn(() => gate.promise.then(() => Promise.reject(new Error('down'))));
    const { request } = await requestFactory(resolveRoles);
    const req = request({ id: 'u1' });
    const pending = [getRoles(req), getRoles(req)];
    gate.resolve([]);

    for (const result of await Promise.allSettled(pending)) {
      expect(result).toMatchObject({ status: 'rejected', reason: { message: 'down' } });
    }

    expect(resolveRoles).toHaveBeenCalledTimes(1);
  });

  it('makes hasRole and rolesOf throw whatever ran before', async () => {
    const { sanitized, request } = await requestFactory(() => Promise.resolve(['finance']));
    const read = sanitized.collections.find(({ slug }) => slug === 'ledgers')!.access!.read!;
    const user = { id: 'u1' };
    const req = request(user);

    await expect(read({ req } as never)).resolves.toBe(true);

    await getRoles(req);

    expect(() => hasRole(req, 'finance')).toThrow(
      'plugin-roles: this resolver is async; use getRoles()',
    );
    expect(() => rolesOf(req)).toThrow('use getRoles()');
    expect(() => hasRole(request(user), 'member')).toThrow('use getRoles()');
    expect(() => hasRole(request({ id: 'u2' }), 'member')).toThrow('use getRoles()');
  });

  it('fails a resolver that waits on its own result instead of hanging', async () => {
    const message = 'plugin-roles: resolveRoles waited on its own result';
    const reentrant: RoleResolver[] = [
      async (req) => {
        await Promise.resolve();

        return getRoles(req);
      },
      (req) => getRoles(req),
    ];

    for (const resolveRoles of reentrant) {
      const error = vi.fn();
      const { sanitized } = await requestFactory(resolveRoles);
      const read = sanitized.collections.find(({ slug }) => slug === 'ledgers')!.access!.read!;
      const req = {
        user: { id: 'u1' },
        frogbot: { config: sanitized, logger: { error } },
      } as unknown as FrogBotRequest;

      await expect(getRoles(req)).rejects.toThrow(message);
      await expect(read({ req } as never)).resolves.toBe(false);
      expect(error).toHaveBeenCalled();
    }
  });

  it('still shares one lookup between concurrent requests for the same user', async () => {
    const gate = deferred<string[]>();
    const resolveRoles = vi.fn(() => gate.promise);
    const { request } = await requestFactory(resolveRoles);
    const user = { id: 'u1' };
    const first = getRoles(request(user));
    const second = Promise.resolve().then(() => getRoles(request(user)));
    gate.resolve(['finance']);

    expect(await Promise.all([first, second])).toEqual([['finance'], ['finance']]);
    expect(resolveRoles).toHaveBeenCalledTimes(1);
  });
});

describe('resolver results', () => {
  it('returns a frozen copy of the listed roles only, sync and async', async () => {
    const own = ['finance', 'okta-group', 7, 'toString'];

    for (const resolveRoles of [() => own, () => Promise.resolve(own)]) {
      const { sanitized, request } = await requestFactory(resolveRoles as never);
      const read = sanitized.collections.find(({ slug }) => slug === 'ledgers')!.access!.read!;
      const req = request({ id: 'u1' });
      const roles = await getRoles(req);

      expect(roles).toEqual(['finance']);
      expect(Object.isFrozen(roles)).toBe(true);
      expect(() => Array.prototype.push.call(roles, 'member')).toThrow(TypeError);
      expect(await getRoles(req)).toEqual(['finance']);
      expect(own).toEqual(['finance', 'okta-group', 7, 'toString']);
      await expect(read({ req } as never)).resolves.toBe(true);
    }
  });

  it('freezes what rolesOf returns and leaves req.user.roles alone', async () => {
    const { request } = await requestFactory();
    const user = { id: 'u1', roles: ['member', 'ghost'] };
    const roles = rolesOf(request(user));

    expect(roles).toEqual(['member']);
    expect(Object.isFrozen(roles)).toBe(true);
    expect(user.roles).toEqual(['member', 'ghost']);
    expect(Object.isFrozen(user.roles)).toBe(false);
  });

  it('treats a non-array result as no roles, sync and async', async () => {
    for (const resolveRoles of [() => undefined, () => Promise.resolve(undefined)]) {
      const { request } = await requestFactory(resolveRoles as never);
      const req = request({ id: 'u1' });

      await expect(getRoles(req)).resolves.toEqual([]);
    }

    const { request } = await requestFactory((() => undefined) as never);

    expect(hasRole(request({ id: 'u1' }), 'finance')).toBe(false);
  });
});

describe('cache scope', () => {
  it("keeps each config's roles apart for one user object", async () => {
    const user = { id: 'u1', roles: ['finance', 'member'] };
    const narrow = await rolesPlugin({ roles: ['member'] })(
      config({ collections: [{ slug: 'users', auth: true, fields: [] }] }),
    );

    const wide = await rolesPlugin({ roles: ['finance', 'member'] })(config());
    const request = (sanitized: FrogBotConfig) =>
      ({ user, frogbot: { config: sanitized } }) as unknown as FrogBotRequest;

    expect(await getRoles(request(narrow))).toEqual(['member']);
    expect(await getRoles(request(wide))).toEqual(['finance', 'member']);
  });
});

describe('bound field access', () => {
  it('does not grant when a function clause returns a Where', async () => {
    const { sanitized, request } = await requestFactory(undefined, {
      collections: [
        { slug: 'users', auth: true, fields: [] },
        {
          slug: 'ledgers',
          fields: [
            {
              name: 'total',
              type: 'number',
              access: { read: allow('finance', () => ({ owner: { equals: 'x' } }) as never) },
            },
          ],
        },
      ],
    });

    const field = sanitized.collections.find(({ slug }) => slug === 'ledgers')!.fields[0];
    const read = (field as { access: { read: (args: object) => Promise<unknown> } }).access.read;

    await expect(
      read({ req: request({ id: 'm', roles: ['member'] }), siblingData: {} }),
    ).resolves.toBe(false);
    await expect(
      read({ req: request({ id: 'f', roles: ['finance'] }), siblingData: {} }),
    ).resolves.toBe(true);
  });
});

describe('allow() on agents and tools', () => {
  const refundOrder = {
    slug: 'refundOrder',
    description: 'Refund an order.',
    access: allow('finance'),
    execute: () => 'ok',
  };

  function runConfig(access = allow('finance')): Partial<FrogBotConfig> {
    return {
      ai: { providers: { openai: { apiKey: 'test' } } },
      tools: [refundOrder] as never,
      agents: [
        {
          slug: 'finance',
          instructions: 'Finance.',
          access,
          tools: [refundOrder] as never,
        },
      ],
    };
  }

  it('lets only users with the role use the agent and be offered the tool', async () => {
    const { sanitized, request } = await requestFactory(
      (req) => Promise.resolve((req.user as { id: string }).id === 'f' ? ['finance'] : ['member']),
      runConfig(),
    );

    const agent = sanitized.agents!.find(({ slug }) => slug === 'finance')!;
    const rootTool = (sanitized.tools as unknown as (typeof refundOrder)[])[0];
    const agentTool = (agent.tools as unknown as (typeof refundOrder)[])[0];

    for (const access of [agent.access!, rootTool.access, agentTool.access]) {
      await expect(access(agentArgs(request({ id: 'f' })) as never)).resolves.toBe(true);
      await expect(access(agentArgs(request({ id: 'm' })) as never)).resolves.toBe(false);
      await expect(access(agentArgs(request(null)) as never)).resolves.toBe(false);
    }
  });

  it('rejects unknown roles and own clauses at boot', () => {
    const plugin = rolesPlugin({ roles: ['finance'] });

    expect(() => plugin(config(runConfig(allow('financ'))))).toThrow("Role 'financ' is not listed");
    expect(() =>
      plugin(config(runConfig(allow({ role: 'finance', own: 'owner' }) as never))),
    ).toThrow("own clauses cannot be used on agent 'finance'");
    expect(() =>
      plugin(config({ tools: [{ ...refundOrder, access: allow('financ') }] as never })),
    ).toThrow("Role 'financ' is not listed");
  });

  it("binds allow() on a client tool's client.access and checks its roles at boot", async () => {
    const askFinance = {
      slug: 'askFinance',
      description: 'Ask finance.',
      inputSchema: {} as never,
      outputSchema: {} as never,
      client: { kind: 'question', access: allow('finance') },
    };

    const plugin = rolesPlugin({ roles: ['finance'] });
    const withTool = (tool: object) =>
      config({
        tools: [tool] as never,
        agents: [{ slug: 'a', instructions: 'A.', tools: [tool] as never }],
      });

    expect(() =>
      plugin(withTool({ ...askFinance, client: { kind: 'question', access: allow('financ') } })),
    ).toThrow("Role 'financ' is not listed");
    expect(() =>
      plugin(
        withTool({
          ...askFinance,
          client: { kind: 'question', access: allow({ role: 'finance', own: 'owner' }) as never },
        }),
      ),
    ).toThrow("own clauses cannot be used on tool 'askFinance'");

    const { sanitized, request } = await requestFactory(
      (req) => Promise.resolve((req.user as { id: string }).id === 'f' ? ['finance'] : []),
      { tools: [askFinance] as never },
    );

    const access = (sanitized.tools as unknown as (typeof askFinance)[])[0].client.access;
    const args = (req: FrogBotRequest) => ({ req, call: {} }) as never;

    await expect(access(args(request({ id: 'f' })))).resolves.toBe(true);
    await expect(access(args(request({ id: 'm' })))).resolves.toBe(false);
  });
});
