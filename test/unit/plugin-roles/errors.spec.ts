import { buildConfig, type FrogBotConfig, type FrogBotRequest, type Plugin } from 'frogbot';
import { describe, expect, it } from 'vitest';

import { allow, rolesPlugin } from '../../../packages/plugins/plugin-roles/src/index.js';

function config(extra: Partial<FrogBotConfig> = {}): FrogBotConfig {
  return {
    secret: 'test',
    db: {} as never,
    collections: [
      { slug: 'users', auth: true, fields: [] },
      { slug: 'ledgers', fields: [{ name: 'total', type: 'number' }] },
    ],
    ...extra,
  };
}

const plugin = rolesPlugin({ roles: ['finance', 'member'] });

describe('unlisted role errors', () => {
  it('name the collection and operation, and suggest the nearest role', () => {
    const input = config();
    input.collections[1].access = { read: allow('financ') };

    expect(() => plugin(input)).toThrow(
      "[plugin-roles] Role 'financ' on collection 'ledgers' access.read is not listed in rolesPlugin(). Did you mean \"finance\"?",
    );
  });

  it('name the field and its collection', () => {
    const input = config();

    input.collections[1].fields = [
      { name: 'total', type: 'number', access: { read: allow('membr') } },
    ];

    expect(() => plugin(input)).toThrow(
      "Role 'membr' on field 'total' of collection 'ledgers' is not listed in rolesPlugin(). Did you mean \"member\"?",
    );
  });

  it('name the agent and the tool', () => {
    const tool = {
      slug: 'refundOrder',
      description: 'Refund.',
      access: allow('financ'),
      execute: () => 'ok',
    };

    expect(() =>
      plugin(config({ agents: [{ slug: 'ops', instructions: 'Ops.', access: allow('financ') }] })),
    ).toThrow(
      "Role 'financ' on agent 'ops' is not listed in rolesPlugin(). Did you mean \"finance\"?",
    );
    expect(() => plugin(config({ tools: [tool] as never }))).toThrow(
      "Role 'financ' on tool 'refundOrder' is not listed",
    );
  });

  it('name a jobs collection override', async () => {
    const input = config({
      jobs: {
        jobsCollectionOverrides: ({ defaultJobsCollection }) => ({
          ...defaultJobsCollection,
          access: { read: allow('membr') },
        }),
      },
    });

    const result = await plugin(input);

    expect(() =>
      result.jobs!.jobsCollectionOverrides!({
        defaultJobsCollection: { slug: 'payload-jobs', fields: [] },
      }),
    ).toThrow("Role 'membr' on collection 'payload-jobs' access.read is not listed");
  });

  it('name an agent added by a later plugin when its access first runs', async () => {
    const late: Plugin = Object.assign(
      (input: FrogBotConfig) => ({
        ...input,
        agents: [{ slug: 'late', instructions: 'Late.', access: allow('financ') }],
      }),
      { order: 200 },
    );

    const built = await buildConfig(
      config({
        ai: {
          providers: { openai: { apiKey: 'test' } },
          defaultModel: 'openai/gpt-5.4-mini',
        } as never,
        plugins: [plugin, late],
      }),
    );

    const agent = built.agents!.find(({ slug }) => slug === 'late')!;
    const req = {
      user: { id: 'u1', roles: ['finance'] },
      frogbot: { config: built },
    } as unknown as FrogBotRequest;

    await expect(agent.access!({ req, agent: { slug: 'late' } } as never)).rejects.toThrow(
      "Role 'financ' on agent 'late' is not listed",
    );
  });

  it("check the roles in rolesFieldAccess at boot, like every other field's", () => {
    expect(() =>
      rolesPlugin({ roles: ['admin'], rolesFieldAccess: { update: allow('admn') } })(config()),
    ).toThrow("Role 'admn' on field 'roles' of collection 'users' is not listed");
  });
});
