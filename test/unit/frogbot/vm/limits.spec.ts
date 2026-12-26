import { describe, expect, it } from 'vitest';

import { fakeVMAdapter } from '../../../../packages/frogbot/src/exports/vm-testing.js';
import { checkNetwork, specOf } from '../../../../packages/frogbot/src/vm/machine.js';
import { sanitizeVM } from '../../../../packages/frogbot/src/vm/sanitize.js';

describe('rule limits', () => {
  it('refuses an adapter without capabilities.network at startup', () => {
    const adapter = fakeVMAdapter();
    const { network: _, ...capabilities } = adapter.capabilities;

    expect(() =>
      sanitizeVM({ collections: [], vm: { ...adapter, capabilities } as never }),
    ).toThrow('capabilities.network');
  });

  it('refuses credentialPorts that are not port numbers at startup', () => {
    const adapter = fakeVMAdapter();
    const network = { ...adapter.capabilities.network, credentialPorts: [443, 0] };

    expect(() =>
      sanitizeVM({
        collections: [],
        vm: { ...adapter, capabilities: { ...adapter.capabilities, network } },
      }),
    ).toThrow('credentialPorts');
  });

  it('refuses a machineFor that is not a function at startup', () => {
    const adapter = { ...fakeVMAdapter(), machineFor: 'node-web' } as never;

    expect(() => sanitizeVM({ collections: [], vm: adapter })).toThrow('machineFor');
  });

  it('keeps a limited rule when a credential names its host with port 443', () => {
    const spec = specOf({
      network: [{ host: 'github.com', methods: 'get' }],
      credentials: { T: { hosts: ['github.com:443'] } },
    });

    expect(spec.network).toEqual([{ host: 'github.com', methods: 'get' }]);
  });

  it('refuses a plain wildcard that lifts a limited rule, and allows a narrower one', () => {
    const limited = { host: 'api.github.com', methods: 'get-post' };

    for (const plain of ['*.github.com', { host: '*.GitHub.com.' }]) {
      expect(() => checkNetwork([limited, plain], 'network')).toThrow('lifts the limits');
    }

    expect(() => checkNetwork([limited, 'github.com', limited], 'network')).not.toThrow();
  });

  it('lets a limited rule replace a plain rule for the same host', () => {
    const limited = { host: 'api.github.com', methods: 'get' as const, paths: ['/repos/acme/'] };

    for (const plain of ['api.github.com', { host: 'API.github.com.' }, 'api.github.com:443']) {
      const network = ['registry.npmjs.org', plain, limited];

      expect(() => checkNetwork(network, 'network')).not.toThrow();
      expect(specOf({ network }).network).toEqual(['registry.npmjs.org', limited]);
    }
  });

  it('refuses a wildcard credential host that would lift a limited rule', () => {
    expect(() =>
      specOf({
        network: [{ host: 'api.github.com', paths: ['/repos/acme/'] }],
        credentials: { T: { hosts: ['*.github.com'] } },
      }),
    ).toThrow(
      expect.objectContaining({
        code: 'vm.invalid',
        message: expect.stringContaining('*.github.com'),
      }),
    );
    expect(
      specOf({ network: ['api.github.com'], credentials: { T: { hosts: ['*.github.com'] } } })
        .network,
    ).toEqual(['api.github.com', '*.github.com']);
  });

  it('keeps a limited wildcard rule that a credential names exactly, and refuses one it falls under', () => {
    const rule = { host: '*.github.com', methods: 'get' } as const;

    expect(
      specOf({ network: [rule], credentials: { T: { hosts: ['*.github.com'] } } }).network,
    ).toEqual([rule]);
    expect(() =>
      specOf({ network: [rule], credentials: { T: { hosts: ['api.github.com'] } } }),
    ).toThrow(
      expect.objectContaining({
        code: 'vm.invalid',
        message: expect.stringContaining('api.github.com'),
      }),
    );
  });

  it.each(['github.com.', 'GitHub.com.', 'github.com.:443'])(
    "keeps the GET-only rule on github.com when a credential names it as '%s'",
    (host) => {
      const rule = { host: 'github.com', methods: 'get' } as const;

      expect(specOf({ network: [rule], credentials: { T: { hosts: [host] } } }).network).toEqual([
        rule,
      ]);
    },
  );

  it('treats a rule with only a host like the host string', () => {
    const credentials = { T: { hosts: ['api.github.com'] } };

    expect(specOf({ network: ['*.github.com'], credentials }).network).toEqual([
      '*.github.com',
      'api.github.com',
    ]);
    expect(specOf({ network: [{ host: '*.github.com' }], credentials }).network).toEqual([
      { host: '*.github.com' },
      'api.github.com',
    ]);
    expect(
      specOf({ network: [{ host: '*.github.com', methods: 'all' }], credentials }).network,
    ).toEqual([{ host: '*.github.com', methods: 'all' }, 'api.github.com']);
  });
});
