import { describe, expect, it } from 'vitest';

import type { VMMachine } from '../../../../packages/frogbot/src/exports/vm.js';
import { fakeVMAdapter } from '../../../../packages/frogbot/src/exports/vm-testing.js';
import {
  credentialsOf,
  machineOf,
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

describe('specOf', () => {
  const credentials = { A: { hosts } };

  it.each([
    [{}, 'none'],
    [{ network: 'open', credentials }, 'open'],
    [{ network: 'none', credentials }, hosts],
    [{ network: ['a.dev', 'github.com'], credentials }, ['a.dev', 'github.com']],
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
