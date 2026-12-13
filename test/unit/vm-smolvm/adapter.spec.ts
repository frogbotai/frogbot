import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { VMAdapter, VMBinding, VMDriver } from '../../../packages/frogbot/src/exports/vm.js';
import { testVMAdapter } from '../../../packages/frogbot/src/exports/vm-testing.js';
import {
  createSmolvmMachineClient,
  smolvmAdapter,
  smolvmDriver,
} from '../../../packages/vm-smolvm/src/index.js';
import { type FakeSmolvm, startFakeSmolvm } from './fakeSmolvm.js';

function publishedAs(a: string, b: string, host: number): string {
  return [a, b].some((url) => new URL(url).port === String(host)) ? 'published' : 'stale';
}

const placeholderTLS = { ca: 'ca', cert: 'cert', key: 'key' };

async function readAll(driver: VMDriver, execId: string) {
  let after = 0;
  let output = '';

  for (let page = 0; page < 50; page += 1) {
    const read = await driver.exec.read({ execId, after, waitMs: 1_000 });

    for (const chunk of read.chunks) output += new TextDecoder().decode(chunk.data);

    after = read.next;

    if (read.exit) return { output, exit: read.exit };
  }

  throw new Error(`exec ${execId} never exited`);
}

describe('smolvmAdapter', () => {
  let smolvm: FakeSmolvm;

  async function started(vmId: string): Promise<VMDriver> {
    const adapter = smolvmAdapter({ url: smolvm.url });
    const { binding } = await adapter.create({ vmId, labels: { 'frogbot-vm': vmId } });

    await adapter.start({ vmId, binding, credentials: {} });

    return adapter.connect({ vmId, binding });
  }

  beforeAll(async () => {
    smolvm = await startFakeSmolvm();
  });

  afterAll(() => smolvm.close());

  it('passes the VM adapter kit against a smolvm server, with every host event simulated', async () => {
    await expect(
      testVMAdapter(smolvmAdapter({ url: smolvm.url }), { simulate: smolvm.simulate }),
    ).resolves.toBeUndefined();
  });

  it('adopts the machine a 409 names when its labels match, and refuses one that is another VM', async () => {
    const adapter = smolvmAdapter({ url: smolvm.url });
    const labels = { 'frogbot-vm': 'adopt-1' };
    const first = await adapter.create({ vmId: 'adopt-1', labels });
    const count = smolvm.simulate.machines();

    await expect(adapter.create({ vmId: 'adopt-1', labels })).resolves.toEqual(first);
    expect(smolvm.simulate.machines()).toBe(count);

    await expect(
      adapter.create({ vmId: 'adopt-1', labels: { 'frogbot-vm': 'someone-else' } }),
    ).rejects.toThrow("a machine named 'frogbot-adopt-1' exists and isn't VM 'adopt-1'");

    await adapter.destroy({ vmId: 'adopt-1', binding: first.binding });
  });

  it('sends credential values before every start and resume, and keeps them out of the binding', async () => {
    const adapter = smolvmAdapter({ url: smolvm.url });
    const { binding } = await adapter.create({
      vmId: 'creds-1',
      labels: { 'frogbot-vm': 'creds-1' },
    });

    const ref = { vmId: 'creds-1', binding };

    smolvm.requests.length = 0;
    await adapter.start({ ...ref, credentials: { TOKEN: 'secret-1' } });
    await adapter.pause!(ref);
    await adapter.resume!({ ...ref, credentials: { TOKEN: 'secret-2' } });

    expect(smolvm.requests.filter((line) => !line.startsWith('GET'))).toEqual([
      'PUT /api/v1/machines/frogbot-creds-1/credential-values',
      'POST /api/v1/machines/frogbot-creds-1/start',
      'POST /api/v1/machines/frogbot-creds-1/pause',
      'PUT /api/v1/machines/frogbot-creds-1/credential-values',
      'POST /api/v1/machines/frogbot-creds-1/resume',
    ]);
    expect(smolvm.simulate.credentials(binding)).toEqual({ TOKEN: 'secret-2' });
    expect(binding).toEqual({ url: smolvm.url, machine: 'frogbot-creds-1' });

    await adapter.destroy({ vmId: 'creds-1', binding });
  });

  it('keeps both ports published when two endpoints open at once', async () => {
    const adapter = smolvmAdapter({ url: smolvm.url });
    const { binding } = await adapter.create({
      vmId: 'ports-1',
      labels: { 'frogbot-vm': 'ports-1' },
    });

    const ref = { vmId: 'ports-1', binding };

    await adapter.start({ ...ref, credentials: {} });

    const driver = await adapter.connect(ref);
    const [web, vite] = await Promise.all([
      driver.endpoint!({ port: 3000, protocol: 'http' }),
      driver.endpoint!({ port: 5173, protocol: 'http' }),
    ]);

    const info = (await (await fetch(`${smolvm.url}/api/v1/machines/frogbot-ports-1`)).json()) as {
      ports: { host: number; guest: number }[];
    };

    expect(
      info.ports
        .map(({ guest, host }) => `${publishedAs(web.url, vite.url, host)}:${guest}`)
        .sort(),
    ).toEqual(['published:3000', 'published:5173']);

    await adapter.destroy({ vmId: 'ports-1', binding });
  });

  it('runs any execId, though smolvm takes only 8 to 64 of A-Z a-z 0-9 _ -', async () => {
    const driver = await started('exec-id-1');

    for (const execId of ['build', 'a.b/c d', 'x'.repeat(100)]) {
      await driver.exec.start({ execId, command: 'echo hi' });
      await driver.exec.start({ execId, command: 'echo hi' });

      expect(await readAll(driver, execId), execId).toEqual({ output: 'hi\n', exit: { code: 0 } });
    }

    expect((await driver.exec.list()).map(({ execId }) => execId).sort()).toEqual(
      ['a.b/c d', 'build', 'x'.repeat(100)].sort(),
    );
  });

  it('keeps a finished command exit and output after a late kill, as the fake VM does', async () => {
    const driver = await started('late-kill-1');
    const execId = 'late-kill-exec';

    await driver.exec.start({ execId, command: 'echo done' });

    const before = await readAll(driver, execId);

    await driver.exec.kill({ execId });

    expect(before).toEqual({ output: 'done\n', exit: { code: 0 } });
    expect(await readAll(driver, execId)).toEqual(before);
  });

  it('reports a machine the server no longer has as lost', async () => {
    const adapter = smolvmAdapter({ url: smolvm.url });
    const binding = { url: smolvm.url, machine: 'frogbot-gone' };

    await expect(adapter.inspect({ vmId: 'gone', binding })).resolves.toMatchObject({
      state: 'lost',
    });
    await expect(adapter.destroy({ vmId: 'gone', binding })).resolves.toBeUndefined();
  });

  it('refuses plain HTTP to another host at startup', () => {
    expect(() => smolvmAdapter({ url: 'http://10.0.0.5:8080' })).toThrow(
      'plain HTTP to another host',
    );
    expect(() => smolvmAdapter({ url: 'http://localhost:8080' })).not.toThrow();
  });

  it('refuses https:// to another host without mutual TLS at startup', () => {
    expect(() => smolvmAdapter({ url: 'https://smolvm.example.com:8443' })).toThrow(
      'needs mutual TLS',
    );
  });

  it('reaches ports only on a server on this host, since smolvm publishes them on loopback', async () => {
    expect(smolvmAdapter({ url: smolvm.url }).capabilities.ports).toBe(true);

    const remote = smolvmAdapter({ url: 'https://vm-1.internal:8443', tls: placeholderTLS });
    const driver = await remote.connect({
      vmId: 'remote-1',
      binding: { url: 'https://vm-1.internal:8443', machine: 'frogbot-remote-1' },
    });

    expect(remote.capabilities.ports).toBe(false);
    expect(driver.endpoint).toBeUndefined();
  });
});

describe('a placement-service adapter built from the client exports', () => {
  let service: FakeSmolvm;

  beforeAll(async () => {
    service = await startFakeSmolvm({ token: 'team-token' });
  });

  afterAll(() => service.close());

  function placementAdapter(): VMAdapter {
    const headers = { authorization: 'Bearer team-token' };
    const call = async (method: string, path: string, body?: unknown) => {
      const response = await fetch(`${service.url}/api/v1/machines${path}`, {
        method,
        headers: { ...headers, 'content-type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });

      if (!response.ok && response.status !== 404) throw new Error(`placement ${response.status}`);

      return response.status === 404
        ? null
        : ((await response.json().catch(() => ({}))) as Record<string, unknown>);
    };

    const machine = (binding: VMBinding) => `/${String(binding.machine)}`;

    return {
      name: 'placement',
      capabilities: { pause: false, branch: false, pty: true, ports: false, watch: false },
      async create({ labels, vmId }) {
        await call('POST', '', { name: `team-${vmId}`, labels });

        return { binding: { machine: `team-${vmId}` } };
      },
      async lookup({ labels }) {
        const list = (await call('GET', '')) as {
          machines: { name: string; labels: Record<string, string> }[];
        };

        const found = list.machines.find((entry) =>
          Object.entries(labels).every(([k, v]) => entry.labels[k] === v),
        );

        return found ? { binding: { machine: found.name } } : null;
      },
      async inspect({ binding }) {
        const found = await call('GET', machine(binding));

        return { state: found ? (found.state === 'running' ? 'running' : 'stopped') : 'lost' };
      },
      async start({ binding, credentials }) {
        await call('PUT', `${machine(binding)}/credential-values`, { values: credentials });
        await call('POST', `${machine(binding)}/start`, {});
      },
      stop: async ({ binding }) => void (await call('POST', `${machine(binding)}/stop`, {})),
      destroy: async ({ binding }) => void (binding && (await call('DELETE', machine(binding)))),
      connect: ({ binding }) =>
        Promise.resolve().then(() =>
          smolvmDriver(
            createSmolvmMachineClient({
              url: service.url,
              headers,
              machine: String(binding.machine),
            }),
          ),
        ),
    };
  }

  it('passes the VM adapter kit', async () => {
    await expect(
      testVMAdapter(placementAdapter(), { simulate: service.simulate }),
    ).resolves.toBeUndefined();
  });
});

describe.skipIf(process.platform !== 'linux')('smolvmAdapter over mutual TLS', () => {
  let dir: string;
  let smolvm: FakeSmolvm;
  const pem = (name: string) => readFileSync(join(dir, name));

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'vm-smolvm-tls-'));

    const openssl = (...args: string[]) =>
      execFileSync('openssl', args, { cwd: dir, stdio: 'ignore' });

    const key = (name: string) => [
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-subj',
      `/CN=${name}`,
      '-keyout',
      `${name}.key`,
    ];

    writeFileSync(join(dir, 'server.ext'), 'subjectAltName=IP:127.0.0.1\n');
    openssl('req', '-x509', ...key('ca'), '-days', '1', '-out', 'ca.pem');
    openssl('req', '-x509', ...key('stranger'), '-days', '1', '-out', 'stranger.pem');

    for (const name of ['server', 'client']) {
      openssl('req', ...key(name), '-out', `${name}.csr`);

      openssl(
        'x509',
        '-req',
        '-in',
        `${name}.csr`,
        '-CA',
        'ca.pem',
        '-CAkey',
        'ca.key',
        '-CAcreateserial',
        '-days',
        '1',
        ...(name === 'server' ? ['-extfile', 'server.ext'] : []),
        '-out',
        `${name}.pem`,
      );
    }

    smolvm = await startFakeSmolvm({
      tls: {
        ca: pem('ca.pem'),
        cert: pem('server.pem'),
        key: pem('server.key'),
        requestCert: true,
        rejectUnauthorized: true,
      },
    });
  });

  afterAll(async () => {
    await smolvm.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('reaches the server with a client certificate, and is refused without one', async () => {
    const tls = { ca: pem('ca.pem'), cert: pem('client.pem'), key: pem('client.key') };
    const adapter = smolvmAdapter({ url: smolvm.url, tls });
    const { binding } = await adapter.create({ vmId: 'tls-1', labels: { 'frogbot-vm': 'tls-1' } });

    await expect(adapter.inspect({ vmId: 'tls-1', binding })).resolves.toEqual({
      state: 'stopped',
    });

    const stranger = smolvmAdapter({
      url: smolvm.url,
      tls: { ...tls, cert: pem('stranger.pem'), key: pem('stranger.key') },
    });

    await expect(
      stranger.lookup!({ vmId: 'tls-1', labels: { 'frogbot-vm': 'tls-1' } }),
    ).rejects.toThrow();
  });
});

describe.skipIf(!process.env.SMOLVM_URL)('smolvmAdapter against a real smolvm server', () => {
  it('passes the VM adapter kit', async () => {
    await expect(
      testVMAdapter(smolvmAdapter({ url: process.env.SMOLVM_URL! }), { timeoutMs: 60_000 }),
    ).resolves.toBeUndefined();
  }, 600_000);
});
