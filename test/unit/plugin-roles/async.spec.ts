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

  it('caches a rejection, and allow() denies', async () => {
    const resolveRoles = vi.fn(() => Promise.reject(new Error('directory down')));
    const { sanitized, request } = await requestFactory(resolveRoles);
    const read = sanitized.collections.find(({ slug }) => slug === 'ledgers')!.access!.read!;
    const req = request({ id: 'u1' });

    await expect(read({ req } as never)).resolves.toBe(false);
    await expect(read({ req } as never)).resolves.toBe(false);
    await expect(getRoles(req)).rejects.toThrow('directory down');
    expect(() => hasRole(req, 'finance')).toThrow('directory down');
    expect(resolveRoles).toHaveBeenCalledTimes(1);
  });

  it('makes hasRole and rolesOf throw until getRoles settles', async () => {
    const { request } = await requestFactory(() => Promise.resolve(['finance']));
    const user = { id: 'u1' };
    const req = request(user);

    expect(() => hasRole(req, 'finance')).toThrow(
      'plugin-roles: this resolver is async; use getRoles()',
    );
    expect(() => rolesOf(req)).toThrow('use getRoles()');

    await getRoles(req);

    expect(hasRole(req, 'finance')).toBe(true);
    expect(rolesOf(req)).toEqual(['finance']);
    expect(hasRole(request(user), 'member')).toBe(false);
  });
});

describe('resolver results', () => {
  it('treats a non-array result as no roles, sync and async', async () => {
    for (const resolveRoles of [() => undefined, () => Promise.resolve(undefined)]) {
      const { request } = await requestFactory(resolveRoles as never);
      const req = request({ id: 'u1' });

      await expect(getRoles(req)).resolves.toEqual([]);
      expect(hasRole(req, 'finance')).toBe(false);
    }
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
});
