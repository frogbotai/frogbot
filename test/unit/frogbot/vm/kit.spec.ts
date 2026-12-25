import { describe, expect, it } from 'vitest';

import { frogbotError } from '../../../../packages/frogbot/src/errors/catalog.js';
import type { VMAdapter, VMDriver } from '../../../../packages/frogbot/src/exports/vm.js';
import {
  fakeVMAdapter,
  testVMAdapter,
} from '../../../../packages/frogbot/src/exports/vm-testing.js';
import { sanitizeVM } from '../../../../packages/frogbot/src/vm/sanitize.js';

function withDriver(adapter: VMAdapter, change: (driver: VMDriver) => VMDriver): VMAdapter {
  return { ...adapter, connect: async (ref) => change(await adapter.connect(ref)) };
}

describe('testVMAdapter', () => {
  it('passes for fakeVMAdapter, with every host event simulated', async () => {
    const adapter = fakeVMAdapter();

    await expect(testVMAdapter(adapter, { simulate: adapter.simulate })).resolves.toBeUndefined();
  });

  it('passes for fakeVMAdapter without lookup, which repeats create instead', async () => {
    const adapter = fakeVMAdapter({ lookup: false });

    await expect(testVMAdapter(adapter, { simulate: adapter.simulate })).resolves.toBeUndefined();
  });

  it('passes for fakeVMAdapter that sends credentials only to port 443, and fails one that forgets to refuse', async () => {
    const network = { methods: true, paths: true, gitPushRefs: true, credentialPorts: [443] };
    const adapter = fakeVMAdapter({ capabilities: { network } });

    await expect(testVMAdapter(adapter, { simulate: adapter.simulate })).resolves.toBeUndefined();

    const loose = fakeVMAdapter();
    const broken = { ...loose, capabilities: { ...loose.capabilities, network } };

    await expect(testVMAdapter(broken, { simulate: loose.simulate })).rejects.toThrow(
      'refuse a credential port',
    );
  });

  it('fails an adapter whose start forgets the credentials', async () => {
    const adapter = fakeVMAdapter();
    const broken = {
      ...adapter,
      start: (args: Parameters<VMAdapter['start']>[0]) =>
        adapter.start({ ...args, credentials: {} }),
    };

    await expect(testVMAdapter(broken, { simulate: adapter.simulate })).rejects.toThrow(
      'start: the host must hold the credentials',
    );
  });

  it('fails an adapter whose create leaves a second machine after a lost answer', async () => {
    const adapter = fakeVMAdapter({ lookup: false });
    let count = 0;
    const broken = {
      ...adapter,
      create: (args: Parameters<VMAdapter['create']>[0]) =>
        adapter.create({ ...args, vmId: `${args.vmId}-${(count += 1)}` }),
    };

    await expect(testVMAdapter(broken, { simulate: adapter.simulate })).rejects.toThrow(
      'create: without `lookup`, a repeated `create` must return the same machine',
    );
  });

  it('fails a driver whose repeated exec.start runs the command again', async () => {
    const adapter = fakeVMAdapter();
    let runs = 0;
    const broken = withDriver(adapter, (driver) => {
      const latest = new Map<string, string>();
      const inner = (id: string) => latest.get(id) ?? id;

      return {
        ...driver,
        exec: {
          ...driver.exec,
          start: async (args) => {
            runs += 1;
            const id = latest.has(args.execId) ? `${args.execId}#${runs}` : args.execId;

            latest.set(args.execId, id);

            return driver.exec.start({ ...args, execId: id });
          },
          read: (args) => driver.exec.read({ ...args, execId: inner(args.execId) }),
          write: (args) => driver.exec.write({ ...args, execId: inner(args.execId) }),
          kill: (args) => driver.exec.kill({ ...args, execId: inner(args.execId) }),
          resize: (args) => driver.exec.resize({ ...args, execId: inner(args.execId) }),
        },
      };
    });

    await expect(testVMAdapter(broken, { simulate: adapter.simulate })).rejects.toThrow(
      'a repeated `start` must not run the command again',
    );
  });

  it('fails a driver whose read ignores after', async () => {
    const adapter = fakeVMAdapter();
    const broken = withDriver(adapter, (driver) => ({
      ...driver,
      exec: { ...driver.exec, read: (args) => driver.exec.read({ ...args, after: 0 }) },
    }));

    await expect(testVMAdapter(broken)).rejects.toThrow(
      '`read` returned a chunk from before `after`',
    );
  });

  it('fails a driver that ignores ifHash', async () => {
    const adapter = fakeVMAdapter();
    const broken = withDriver(adapter, (driver) => ({
      ...driver,
      files: { ...driver.files, write: ({ ifHash: _, ...args }) => driver.files.write(args) },
    }));

    await expect(testVMAdapter(broken)).rejects.toThrow("expected FrogBotError 'vm.conflict'");
  });

  it('fails a driver that throws the wrong error for a missing file', async () => {
    const adapter = fakeVMAdapter();
    const broken = withDriver(adapter, (driver) => ({
      ...driver,
      files: {
        ...driver.files,
        read: async (args) => {
          if ((await driver.files.stat(args)) === null) throw frogbotError('vm.invalid', 'missing');

          return driver.files.read(args);
        },
      },
    }));

    await expect(testVMAdapter(broken)).rejects.toThrow("expected FrogBotError 'vm.not-found'");
  });

  it('fails an adapter that reports a destroyed machine as anything but lost', async () => {
    const adapter = fakeVMAdapter();
    const broken = {
      ...adapter,
      inspect: async (args: Parameters<VMAdapter['inspect']>[0]) => {
        const seen = await adapter.inspect(args);

        return seen.state === 'lost' ? { state: 'failed' as const } : seen;
      },
    };

    await expect(testVMAdapter(broken)).rejects.toThrow(
      "destroy: expected state 'lost', got 'failed'",
    );
  });
});

describe('sanitizeVM', () => {
  it('adds the vms collection', () => {
    expect(sanitizeVM({ collections: [], vm: fakeVMAdapter() }).slug).toBe('vms');
  });

  it('refuses a capability without its methods', () => {
    const { pause: _, ...adapter } = fakeVMAdapter();

    expect(() => sanitizeVM({ collections: [], vm: adapter })).toThrow(
      'an adapter that can pause must define `pause` and `resume`',
    );
  });

  it('refuses a missing method, a bad capability and a taken slug', () => {
    const adapter = fakeVMAdapter();

    expect(() =>
      sanitizeVM({ collections: [], vm: { ...adapter, connect: undefined as never } }),
    ).toThrow('the adapter must define `connect`');
    expect(() =>
      sanitizeVM({
        collections: [],
        vm: { ...adapter, capabilities: { ...adapter.capabilities, pause: true as never } },
      }),
    ).toThrow('`capabilities.pause`');
    expect(() => sanitizeVM({ collections: [{ slug: 'vms', fields: [] }], vm: adapter })).toThrow(
      "collection slug 'vms' is reserved",
    );
  });
});
