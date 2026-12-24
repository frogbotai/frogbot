import { describe, expect, it } from 'vitest';

import type { VMMachine } from '../../../../packages/frogbot/src/exports/vm.js';
import { fakeVMAdapter } from '../../../../packages/frogbot/src/exports/vm-testing.js';
import {
  checkNetwork,
  credentialsOf,
  machineOf,
  requireEnforceable,
  requireHiddenCredentials,
  specOf,
} from '../../../../packages/frogbot/src/vm/machine.js';

const hosts = ['github.com'];

describe('machineOf', () => {
  it('takes a machine as asked, and nothing as the adapter defaults', () => {
    const machine: VMMachine = {
      size: { cpus: 2 },
      network: 'none',
      credentials: { A: { hosts } },
    };

    expect(machineOf(machine)).toEqual(machine);
    expect(machineOf(undefined)).toEqual({});
  });

  it.each([
    ['a backend field', { storageGb: 4 }, "no option 'storageGb'"],
    ['a size of 0', { size: { cpus: 0 } }, 'machine.size.cpus'],
    ['an unknown network', { network: 'closed' }, 'machine.network'],
    ['a number in env', { env: { PORT: 3000 } }, 'machine.env'],
    ['a credential without hosts', { credentials: { A: { hosts: [] } } }, 'credentials.A.hosts'],
    ['a name used twice', { env: { A: 'x' }, credentials: { A: { hosts } } }, 'in both'],
  ])('refuses %s', (_, machine, message) => {
    expect(() => machineOf(machine as unknown as VMMachine)).toThrow(
      expect.objectContaining({ code: 'vm.invalid', message: expect.stringContaining(message) }),
    );
  });
});

describe('network rules', () => {
  it('takes host strings and rules', () => {
    const network = [
      'registry.npmjs.org',
      { host: 'api.github.com', methods: 'get', paths: ['/repos/acme/'] },
      { host: 'github.com', methods: 'get-post', git: { pushRefs: ['refs/heads/agent/*'] } },
    ];

    expect(() => checkNetwork(network, 'network')).not.toThrow();
  });

  it.each([
    [
      'GET only on a git host',
      { host: 'github.com', methods: 'get', git: { pushRefs: [] } },
      'git fetch and push need POST',
    ],
    ['an unknown method', { host: 'a.dev', methods: 'post' }, "'get', 'get-post' or 'all'"],
    ['a path without a slash', { host: 'a.dev', paths: ['repos'] }, 'start with'],
    ['a rule without a host', { methods: 'all' }, 'network[0].host'],
    ['a backend field', { host: 'a.dev', port: 443 }, "no option 'port'"],
    ['an empty host', '', 'network[0]'],
  ])('refuses %s', (_, rule, message) => {
    expect(() => checkNetwork([rule], 'network')).toThrow(
      expect.objectContaining({ code: 'vm.invalid', message: expect.stringContaining(message) }),
    );
  });

  it('refuses a limit the adapter cannot enforce, naming it and the host', () => {
    const adapter = fakeVMAdapter({
      capabilities: { network: { methods: true, paths: false, gitPushRefs: false } },
    });

    expect(() => requireEnforceable(adapter, [{ host: 'a.dev', methods: 'get' }])).not.toThrow();
    expect(() => requireEnforceable(adapter, [{ host: 'a.dev', methods: 'all' }])).not.toThrow();
    expect(() => requireEnforceable(adapter, [{ host: 'a.dev', paths: ['/x/'] }])).toThrow(
      expect.objectContaining({
        code: 'vm.unsupported',
        message: expect.stringContaining("`paths` on 'a.dev'"),
      }),
    );
    expect(() =>
      requireEnforceable(adapter, [{ host: 'github.com', git: { pushRefs: ['refs/heads/x'] } }]),
    ).toThrow(expect.objectContaining({ message: expect.stringContaining('git.pushRefs') }));
    expect(() => requireEnforceable(adapter, ['a.dev', 'b.dev'])).not.toThrow();
  });
});

describe('specOf', () => {
  const credentials = { A: { hosts } };

  it.each([
    [{}, 'none'],
    [{ network: 'open', credentials }, 'open'],
    [{ network: 'none', credentials }, hosts],
    [{ network: ['a.dev', 'github.com'], credentials }, ['a.dev', 'github.com']],
    [{ network: ['a.dev'], credentials }, ['a.dev', 'github.com']],
    [
      { network: [{ host: 'github.com', methods: 'get' }], credentials },
      [{ host: 'github.com', methods: 'get' }],
    ],
  ] as [VMMachine, unknown][])('works out the network of %j', (machine, network) => {
    expect(specOf(machine)).toEqual({ ...machine, network });
  });
});

describe('credentials', () => {
  it('refuses to put a credential in the VM unless it is allowed there', () => {
    const adapter = fakeVMAdapter({ capabilities: { credentials: 'env' } });

    expect(() => requireHiddenCredentials(adapter, { credentials: { A: { hosts } } })).toThrow(
      expect.objectContaining({ code: 'vm.unsupported' }),
    );
    expect(() =>
      requireHiddenCredentials(adapter, { credentials: { A: { hosts, inVm: true } } }),
    ).not.toThrow();
    expect(() =>
      requireHiddenCredentials(fakeVMAdapter(), { credentials: { A: { hosts } } }),
    ).not.toThrow();
  });

  it('accepts only values the machine declares', () => {
    expect(credentialsOf({ A: 'x' }, { credentials: { A: { hosts } } })).toEqual({ A: 'x' });
    expect(() => credentialsOf({ toString: 'x' }, {})).toThrow(
      expect.objectContaining({ code: 'vm.credential-undeclared' }),
    );
  });
});
