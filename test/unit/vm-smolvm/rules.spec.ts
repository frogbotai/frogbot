import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type {
  VMHostRule,
  VMMachine,
  VMMachineSpec,
} from '../../../packages/frogbot/src/exports/vm.js';
import { specOf } from '../../../packages/frogbot/src/vm/machine.js';
import { smolvmAdapter } from '../../../packages/vm-smolvm/src/index.js';
import { type FakeSmolvm, startFakeSmolvm } from './fakeSmolvm.js';

describe('smolvmAdapter network rules', () => {
  let smolvm: FakeSmolvm;

  beforeAll(async () => {
    smolvm = await startFakeSmolvm();
  });

  afterAll(async () => {
    await smolvm.close();
  });

  it('maps rules that allow a whole host, and refuses the limits and ports smolvm cannot enforce', async () => {
    const adapter = smolvmAdapter({ url: smolvm.url });
    const create = (vmId: string, spec: VMMachineSpec) =>
      adapter.create({ vmId, labels: { 'frogbot-vm': vmId }, machine: spec });

    expect(adapter.capabilities.network).toEqual({
      methods: false,
      paths: false,
      gitPushRefs: false,
      credentialPorts: [443],
    });

    const { binding } = await create('rules-1', {
      network: ['pypi.org', { host: 'github.com', methods: 'all' }],
      credentials: { NPM_TOKEN: { hosts: ['registry.npmjs.org:443'] } },
    });

    expect(smolvm.created.get('frogbot-rules-1')).toMatchObject({
      network: { mode: 'allowCidrs', hosts: ['pypi.org', 'github.com'] },
      credentials: {
        credentials: [expect.objectContaining({ allowed_hosts: ['registry.npmjs.org'] })],
      },
    });

    for (const rule of [
      { host: 'github.com', methods: 'get-post' },
      { host: 'api.github.com', paths: ['/repos/acme/'] },
      { host: 'github.com', git: { pushRefs: ['refs/heads/agent/*'] } },
    ] satisfies VMHostRule[]) {
      await expect(create('rules-2', { network: [rule] })).rejects.toMatchObject({
        code: 'vm.unsupported',
      });
      await expect(
        adapter.start({ vmId: 'rules-1', binding, credentials: {}, network: [rule] }),
      ).rejects.toMatchObject({ code: 'vm.unsupported' });
    }

    await expect(
      create('rules-3', {
        network: 'none',
        credentials: { TOKEN: { hosts: ['git.example.com:8443'] } },
      }),
    ).rejects.toMatchObject({
      code: 'vm.unsupported',
      message: expect.stringContaining("'TOKEN' can't go to 'git.example.com:8443'"),
    });
    expect(smolvm.created.has('frogbot-rules-2')).toBe(false);
    expect(smolvm.created.has('frogbot-rules-3')).toBe(false);

    await adapter.destroy({ vmId: 'rules-1', binding });
  });

  it('lets the machine reach a port-443 credential host by its bare name, on create and on start({ network })', async () => {
    const adapter = smolvmAdapter({ url: smolvm.url });
    const machine: VMMachine = {
      network: ['pypi.org'],
      credentials: { NPM_TOKEN: { hosts: ['registry.npmjs.org:443'] } },
    };

    const { binding } = await adapter.create({
      vmId: 'rules-4',
      labels: { 'frogbot-vm': 'rules-4' },
      machine: specOf(machine),
    });

    expect(smolvm.created.get('frogbot-rules-4')).toMatchObject({
      network: { mode: 'allowCidrs', hosts: ['pypi.org', 'registry.npmjs.org'] },
    });

    await adapter.start({
      vmId: 'rules-4',
      binding,
      credentials: {},
      network: specOf({ ...machine, network: ['github.com'] }).network,
    });

    expect(smolvm.networks.get('frogbot-rules-4')).toEqual({
      mode: 'allowCidrs',
      hosts: ['github.com', 'registry.npmjs.org'],
    });

    await adapter.destroy({ vmId: 'rules-4', binding });
  });
});
