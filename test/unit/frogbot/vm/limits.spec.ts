import { describe, expect, it } from 'vitest';

import { fakeVMAdapter } from '../../../../packages/frogbot/src/exports/vm-testing.js';
import { specOf } from '../../../../packages/frogbot/src/vm/machine.js';
import { sanitizeVM } from '../../../../packages/frogbot/src/vm/sanitize.js';

describe('rule limits', () => {
  it('refuses an adapter without capabilities.network at startup', () => {
    const adapter = fakeVMAdapter();
    const { network: _, ...capabilities } = adapter.capabilities;

    expect(() =>
      sanitizeVM({ collections: [], vm: { ...adapter, capabilities } as never }),
    ).toThrow('capabilities.network');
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
});
