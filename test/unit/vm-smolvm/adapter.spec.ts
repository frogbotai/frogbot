import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { frogbotError } from '../../../packages/frogbot/src/errors/catalog.js';
import {
  requireEnforceable,
  type VMAdapter,
  type VMBinding,
  type VMCapabilities,
  type VMDriver,
  type VMMachineSpec,
} from '../../../packages/frogbot/src/exports/vm.js';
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

const machine: VMMachineSpec = { network: 'none' };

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
  let proxied: FakeSmolvm;

  async function started(vmId: string): Promise<VMDriver> {
    const adapter = smolvmAdapter({ url: smolvm.url });
    const { binding } = await adapter.create({ vmId, labels: { 'frogbot-vm': vmId }, machine });

    await adapter.start({ vmId, binding, credentials: {} });

    return adapter.connect({ vmId, binding });
  }

  beforeAll(async () => {
    smolvm = await startFakeSmolvm();

    proxied = await startFakeSmolvm({
      authorization: `Basic ${Buffer.from('app:p@ss').toString('base64')}`,
    });
  });

  afterAll(async () => {
    await smolvm.close();
    await proxied.close();
  });

  it('passes the VM adapter kit against a smolvm server, with every host event simulated', async () => {
    await expect(
      testVMAdapter(smolvmAdapter({ url: smolvm.url }), { simulate: smolvm.simulate }),
    ).resolves.toBeUndefined();
  });

  it('adopts the machine a 409 names when its labels match, and refuses one that is another VM', async () => {
    const adapter = smolvmAdapter({ url: smolvm.url });
    const labels = { 'frogbot-vm': 'adopt-1' };
    const first = await adapter.create({ vmId: 'adopt-1', labels, machine });
    const count = smolvm.simulate.machines();

    await expect(adapter.create({ vmId: 'adopt-1', labels, machine })).resolves.toEqual(first);
    expect(smolvm.simulate.machines()).toBe(count);

    await expect(
      adapter.create({ vmId: 'adopt-1', labels: { 'frogbot-vm': 'someone-else' }, machine }),
    ).rejects.toThrow("a machine named 'frogbot-adopt-1' exists and isn't VM 'adopt-1'");

    await adapter.destroy({ vmId: 'adopt-1', binding: first.binding });
  });

  it('sends credential values before every start and resume, and keeps them out of the binding', async () => {
    const adapter = smolvmAdapter({ url: smolvm.url });
    const { binding } = await adapter.create({
      vmId: 'creds-1',
      labels: { 'frogbot-vm': 'creds-1' },
      machine: { ...machine, credentials: { TOKEN: { hosts: ['example.com'] } } },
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

  it('turns a machine into the smolvm create body', async () => {
    const adapter = smolvmAdapter({ url: smolvm.url });
    const labels = { 'frogbot-vm': 'body-1' };
    const { binding } = await adapter.create({
      vmId: 'body-1',
      labels,
      machine: {
        image: 'node:22',
        size: { cpus: 4, memoryMb: 8192, diskGb: 40 },
        env: { NODE_ENV: 'development' },
        network: ['registry.npmjs.org', '*.github.com', 'github.com'],
        workdir: '/app',
        credentials: { GITHUB_TOKEN: { hosts: ['github.com', '*.github.com'] } },
      },
    });

    expect(smolvm.created.get('frogbot-body-1')).toEqual({
      name: 'frogbot-body-1',
      labels,
      image: 'node:22',
      cpus: 4,
      memoryMb: 8192,
      storageGb: 40,
      env: { NODE_ENV: 'development' },
      network: { mode: 'allowCidrs', hosts: ['registry.npmjs.org', 'github.com'] },
      workdir: '/app',
      credentials: {
        credentials: [
          {
            name: 'GITHUB_TOKEN',
            environment_variable: 'GITHUB_TOKEN',
            allowed_hosts: ['github.com', '*.github.com'],
          },
        ],
      },
    });
    expect((await adapter.connect({ vmId: 'body-1', binding, workdir: '/app' })).cwd).toBe('/app');

    await adapter.destroy({ vmId: 'body-1', binding });
  });

  it('changes the network before a start, and asks for a stop when smolvm needs one', async () => {
    const adapter = smolvmAdapter({ url: smolvm.url });
    const { binding } = await adapter.create({
      vmId: 'net-1',
      labels: { 'frogbot-vm': 'net-1' },
      machine: { network: 'open' },
    });

    const ref = { vmId: 'net-1', binding, credentials: {} };

    await adapter.start({ ...ref, network: ['pypi.org'] });

    expect(smolvm.networks.get('frogbot-net-1')).toEqual({
      mode: 'allowCidrs',
      hosts: ['pypi.org'],
    });

    await expect(adapter.start({ ...ref, network: 'none' })).rejects.toMatchObject({
      code: 'vm.running',
    });

    await adapter.stop(ref);
    await adapter.start({ ...ref, network: 'none' });

    expect(smolvm.networks.get('frogbot-net-1')).toEqual({ mode: 'blocked' });

    await adapter.destroy(ref);
  });

  it('sends an empty update to revoke values on a machine with credential bindings', async () => {
    const adapter = smolvmAdapter({ url: smolvm.url });
    const vmId = 'policy-revoke';
    const saved: VMMachineSpec = {
      network: ['git.example.com'],
      credentials: { TOKEN: { hosts: ['git.example.com'] } },
    };

    const { binding } = await adapter.create({
      vmId,
      labels: { 'frogbot-vm': vmId },
      machine: saved,
    });

    const ref = { vmId, binding, machine: saved };

    await adapter.start({ ...ref, credentials: { TOKEN: 'value' } });

    expect(smolvm.simulate.credentials(binding)).toEqual({ TOKEN: 'value' });

    await adapter.start({ ...ref, credentials: {} });

    expect(smolvm.simulate.credentials(binding)).toEqual({});

    await adapter.destroy(ref);
  });

  async function policyMachine(state: string) {
    const adapter = smolvmAdapter({ url: smolvm.url });
    const vmId = 'policy-failure-' + state;
    const { binding } = await adapter.create({ vmId, labels: { 'frogbot-vm': vmId }, machine });
    const ref = { vmId, binding, machine };

    if (state === 'running') await adapter.start({ ...ref, credentials: {} });

    return { adapter, vmId, ref };
  }

  it.each(['stopped', 'running'])(
    'restores the saved network after a failed change on a %s machine',
    async (state) => {
      const { adapter, vmId, ref } = await policyMachine(state);

      await expect(
        adapter.start({
          ...ref,
          network: ['docs.example.invalid'],
          credentials: { UNDECLARED: 'value' },
        }),
      ).rejects.toThrow();

      expect(smolvm.networks.get('frogbot-' + vmId)).toEqual({ mode: 'blocked' });
      expect(await adapter.inspect(ref)).toMatchObject({ state: 'stopped' });

      await adapter.destroy(ref);
    },
  );

  async function withProxy(
    failing: (line: string) => 'before' | 'after' | undefined,
    run: (url: string) => Promise<void>,
  ) {
    const proxy = createServer((req, res) => {
      const when = failing(`${req.method} ${req.url}`);

      if (when === 'before') return void res.destroy();

      const forwarded = request(
        smolvm.url + req.url,
        { method: req.method, headers: req.headers },
        (answer) => {
          if (when === 'after') {
            answer.on('end', () => res.destroy()).resume();

            return;
          }

          res.writeHead(answer.statusCode!, answer.headers);
          answer.pipe(res);
        },
      );

      req.pipe(forwarded);
    });

    await new Promise<void>((resolve) => proxy.listen(0, '127.0.0.1', resolve));

    try {
      await run(`http://127.0.0.1:${(proxy.address() as AddressInfo).port}`);
    } finally {
      proxy.closeAllConnections();
      proxy.close();
    }
  }

  const hosts: VMMachineSpec = { network: ['git.example.com'] };

  async function runningVM(url: string, vmId: string, machine = hosts) {
    const adapter = smolvmAdapter({ url });
    const labels = { 'frogbot-vm': vmId };
    const { binding } = await adapter.create({ vmId, labels, machine });
    const ref = { vmId, binding, machine, credentials: {} };

    await adapter.start(ref);

    return { adapter, ref };
  }

  it('restores the saved network when the answer to the change is lost', async () => {
    let changes = 0;

    await withProxy(
      (line) => (line.endsWith('/network') && changes++ === 0 ? 'after' : undefined),
      async (url) => {
        const { adapter, ref } = await runningVM(url, 'policy-lost-answer');

        await expect(
          adapter.start({ ...ref, network: ['git.example.com', 'wide.example.com'] }),
        ).rejects.toMatchObject({ code: 'vm.unreachable' });

        expect(smolvm.networks.get('frogbot-policy-lost-answer')).toEqual({
          mode: 'allowCidrs',
          hosts: ['git.example.com'],
        });

        await adapter.destroy(ref);
      },
    );
  });

  it('leaves a running machine running when the request to change an open network is lost', async () => {
    let changes = 0;

    await withProxy(
      (line) => (line.endsWith('/network') && changes++ === 0 ? 'before' : undefined),
      async (url) => {
        const adapter = smolvmAdapter({ url });
        const machine: VMMachineSpec = { network: 'open' };
        const { ref } = await runningVM(url, 'policy-lost-request', machine);

        await expect(adapter.start({ ...ref, network: 'none' })).rejects.toMatchObject({
          code: 'vm.unreachable',
        });

        expect(await adapter.inspect(ref)).toMatchObject({ state: 'running' });

        await adapter.destroy(ref);
      },
    );
  });

  it('leaves a running machine running when it refuses the change', async () => {
    const adapter = smolvmAdapter({ url: smolvm.url });
    const { ref } = await runningVM(smolvm.url, 'policy-refused');

    await expect(adapter.start({ ...ref, network: 'open' })).rejects.toMatchObject({
      code: 'vm.running',
    });

    expect(await adapter.inspect(ref)).toMatchObject({ state: 'running' });

    await adapter.destroy(ref);
  });

  it('reports why a start failed when restoring the network fails too', async () => {
    let down = false;

    await withProxy(
      (line) => {
        if (down && /\/(network|stop)$/.test(line)) return 'before';
        if (line.endsWith('/network')) down = true;

        return undefined;
      },
      async (url) => {
        const { adapter, ref } = await runningVM(url, 'policy-both-fail');

        await expect(
          adapter.start({
            ...ref,
            network: ['wide.example.com'],
            credentials: { UNDECLARED: 'value' },
          }),
        ).rejects.toThrow(/no binding/);

        await adapter.destroy(ref);
      },
    );
  });

  it('reconciles an interrupted change on a fresh adapter without rewriting a live policy', async () => {
    const vmId = 'policy-retry';
    const { binding } = await smolvmAdapter({ url: smolvm.url }).create({
      vmId,
      labels: { 'frogbot-vm': vmId },
      machine,
    });

    smolvm.networks.set('frogbot-' + vmId, { mode: 'allowCidrs', hosts: ['docs.example.invalid'] });

    const adapter = smolvmAdapter({ url: smolvm.url });
    const ref = { vmId, binding, machine, credentials: {} };

    await adapter.start(ref);

    expect(smolvm.networks.get('frogbot-' + vmId)).toEqual({ mode: 'blocked' });

    smolvm.requests.length = 0;
    await adapter.start(ref);
    await adapter.pause!(ref);
    await adapter.start(ref);

    expect(await adapter.inspect(ref)).toMatchObject({ state: 'running' });
    expect(smolvm.requests.some((line) => line.endsWith('/network'))).toBe(false);
    expect(smolvm.requests.some((line) => line.endsWith('/credential-values'))).toBe(false);

    await adapter.destroy(ref);
  });

  it('refuses to boot with a stale policy if the host requires a stop to restore it', async () => {
    const adapter = smolvmAdapter({ url: smolvm.url });
    const vmId = 'policy-running';
    const { binding } = await adapter.create({ vmId, labels: { 'frogbot-vm': vmId }, machine });
    const ref = { vmId, binding, credentials: {} };

    await adapter.start({ ...ref, network: ['docs.example.invalid'] });
    smolvm.requests.length = 0;

    await expect(adapter.start({ ...ref, machine })).rejects.toMatchObject({
      code: 'vm.running',
    });
    expect(smolvm.requests.some((line) => line.endsWith('/start'))).toBe(false);
    expect(smolvm.requests.some((line) => line.endsWith('/credential-values'))).toBe(false);

    await adapter.stop(ref);
    await adapter.start({ ...ref, machine });

    expect(smolvm.networks.get('frogbot-' + vmId)).toEqual({ mode: 'blocked' });

    await adapter.destroy(ref);
  });

  it('signs in with the URL password, and never stores or prints it', async () => {
    const url = proxied.url.replace('://', '://app:p%40ss@');
    const { binding } = await smolvmAdapter({ url }).create({
      vmId: 'auth-1',
      labels: { 'frogbot-vm': 'auth-1' },
      machine,
    });

    expect(binding).toEqual({ url: proxied.url, machine: 'frogbot-auth-1' });

    for (const url of [
      'http://app:hunter2@10.0.0.5:8080',
      'ftp://app:hunter2@vm',
      'http://app:hunter2@',
    ]) {
      expect(() => smolvmAdapter({ url })).toThrow(
        expect.objectContaining({ message: expect.not.stringContaining('hunter2') }),
      );
    }

    expect(() => smolvmAdapter({ url: 'https://app:hunter2@vms.example.com' })).not.toThrow();
  });

  it('keeps both ports published when two endpoints open at once', async () => {
    const adapter = smolvmAdapter({ url: smolvm.url });
    const { binding } = await adapter.create({
      vmId: 'ports-1',
      labels: { 'frogbot-vm': 'ports-1' },
      machine,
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

  it('uses the file workspace for commands and resolves relative directories inside it', async ({
    onTestFinished,
  }) => {
    const adapter = smolvmAdapter({ url: smolvm.url });
    const vmId = 'exec-dir';
    const workdir = '/projects/app';
    const { binding } = await adapter.create({
      vmId,
      labels: { 'frogbot-vm': vmId },
      machine: { ...machine, workdir },
    });

    onTestFinished(() => adapter.destroy({ vmId, binding }));
    await adapter.start({ vmId, binding, credentials: {} });

    const driver = await adapter.connect({ vmId, binding, workdir });

    for (const [execId, cwd, expected] of [
      ['default-dir', undefined, workdir],
      ['relative-dir', 'src', '/projects/app/src'],
      ['absolute-dir', '/tmp', '/tmp'],
    ] as const) {
      await driver.exec.start({ execId, command: 'pwd', cwd });

      expect((await readAll(driver, execId)).output.trim()).toBe(expected);
    }
  });

  it("keeps a command's own exit code 124 apart from a timeout", async () => {
    const driver = await started('exit-124');

    await driver.exec.start({ execId: 'own-124', command: 'exit 124', timeoutMs: 1_000 });
    await driver.exec.start({ execId: 'too-slow', command: 'sleep 30', timeoutMs: 1_000 });

    expect((await readAll(driver, 'own-124')).exit).toEqual({ code: 124 });
    expect((await readAll(driver, 'too-slow')).exit).toEqual({ code: 124, reason: 'timeout' });
    expect((await readAll(driver, 'own-124')).exit).toEqual({ code: 124 });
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

  it("says a server that doesn't answer is unreachable, never that a machine is lost", async () => {
    const server = await startFakeSmolvm();
    const adapter = smolvmAdapter({ url: server.url });
    const labels = { 'frogbot-vm': 'offline-1' };
    const { binding } = await adapter.create({ vmId: 'offline-1', labels, machine });
    const ref = { vmId: 'offline-1', binding };

    await adapter.start({ ...ref, credentials: {} });

    const driver = await adapter.connect(ref);

    await server.close();

    const calls = [
      () => adapter.inspect(ref),
      () => adapter.lookup!({ vmId: 'offline-1', labels }),
      () => adapter.stop(ref),
      () => adapter.destroy(ref),
      () => driver.exec.start({ execId: 'offline-exec', command: 'true' }),
      () => driver.files.stat({ path: '/workspace' }),
    ];

    for (const call of calls) {
      await expect(call()).rejects.toMatchObject({ code: 'vm.unreachable', status: 503 });
    }
  });

  it('keeps an aborted request an abort, not an unreachable server', async () => {
    const adapter = smolvmAdapter({ url: smolvm.url });

    await expect(
      adapter.lookup!({ vmId: 'x', labels: {}, signal: AbortSignal.abort() }),
    ).rejects.toMatchObject({ name: 'AbortError' });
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
    service = await startFakeSmolvm({ authorization: 'Bearer team-token' });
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

    const pathOf = (binding: VMBinding) => `/${String(binding.machine)}`;

    const capabilities: VMCapabilities = {
      pause: false,
      branch: false,
      pty: true,
      ports: false,
      watch: false,
      credentials: 'host',
      network: { methods: false, paths: false, gitPushRefs: false },
    };

    return {
      name: 'placement',
      capabilities,
      async create({ labels, machine: { credentials, network }, vmId }) {
        requireEnforceable({ name: 'placement', capabilities }, network);

        await call('POST', '', {
          name: `team-${vmId}`,
          labels,
          credentials: {
            credentials: Object.keys(credentials ?? {}).map((name) => ({ name })),
          },
        });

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
        const found = await call('GET', pathOf(binding));

        return { state: found ? (found.state === 'running' ? 'running' : 'stopped') : 'lost' };
      },
      async start({ binding, credentials }) {
        const sent = await call('PUT', `${pathOf(binding)}/credential-values`, {
          values: credentials,
        });

        if (!sent) throw frogbotError('vm.not-found', 'The machine is gone.');

        await call('POST', `${pathOf(binding)}/start`, {});
      },
      stop: async ({ binding }) => void (await call('POST', `${pathOf(binding)}/stop`, {})),
      destroy: async ({ binding }) => void (binding && (await call('DELETE', pathOf(binding)))),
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
    const { binding } = await adapter.create({
      vmId: 'tls-1',
      labels: { 'frogbot-vm': 'tls-1' },
      machine,
    });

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
