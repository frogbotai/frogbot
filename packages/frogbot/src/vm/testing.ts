import { randomUUID } from 'node:crypto';

import type { FrogBot } from '../frogbot.js';
import type { TestVMSimulate } from './fake/index.js';
import { VM_LABEL } from './run.js';
import { check, expectCode, fail } from './testing-assert.js';
import { checkFiles, checkWatch } from './testing-files.js';
import { checkPlaceholder, checkRefusal } from './testing-network.js';
import type { VMAdapter, VMBinding, VMDriver, VMExecExit, VMMachineSpec, VMRef } from './types.js';

export type TestVMAdapterOptions = {
  /** A FrogBot instance, passed to the adapter's `init`. */
  frogbot?: FrogBot;
  /** Hooks that cause host events. Each case that needs one is skipped without it. */
  simulate?: TestVMSimulate;
  /** How long one command may take before the case fails. Defaults to 10 seconds. */
  timeoutMs?: number;
};

const MACHINE: VMMachineSpec = {
  network: ['example.com'],
  credentials: { KIT_TOKEN: { hosts: ['example.com'] } },
};

const STATES = ['provisioning', 'running', 'paused', 'stopped', 'failed', 'lost'];

const decoder = new TextDecoder();

async function expectState(name: string, adapter: VMAdapter, ref: VMRef, state: string) {
  const inspected = await adapter.inspect(ref);

  check(
    name,
    STATES.includes(inspected.state),
    `\`inspect\` returned unknown state '${inspected.state}'`,
  );

  check(name, inspected.state === state, `expected state '${state}', got '${inspected.state}'`);
}

function same(a: VMBinding, b: VMBinding): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

type Output = { stdout: string; stderr: string; exit: VMExecExit; next: number };

async function drain(
  name: string,
  driver: VMDriver,
  execId: string,
  timeoutMs: number,
  after = 0,
): Promise<Output> {
  const deadline = Date.now() + timeoutMs;
  const output = { stdout: '', stderr: '' };
  let next = after;

  while (Date.now() < deadline) {
    const page = await driver.exec.read({ execId, after: next, waitMs: 500 });

    for (const chunk of page.chunks) {
      check(name, chunk.offset >= next, '`read` returned a chunk from before `after`');

      output[chunk.stream] += decoder.decode(chunk.data);
    }

    check(name, page.next >= next, '`read` moved `next` backwards');
    next = page.next;

    if (page.exit) return { ...output, exit: page.exit, next };
  }

  fail(name, `exec '${execId}' did not exit within ${timeoutMs} ms`);
}

async function run(name: string, driver: VMDriver, command: string | string[], timeoutMs: number) {
  const execId = randomUUID();

  await driver.exec.start({ execId, command });

  return { execId, ...(await drain(name, driver, execId, timeoutMs)) };
}

async function checkCreate(adapter: VMAdapter, simulate: TestVMSimulate): Promise<VMRef> {
  const name = 'create';
  const vmId = `kit-${randomUUID()}`;
  const labels = { [VM_LABEL]: vmId };
  const { binding } = await adapter.create({ vmId, labels, machine: MACHINE });

  check(name, typeof binding === 'object' && binding !== null, '`create` must return a binding');
  check(name, same(JSON.parse(JSON.stringify(binding)), binding), 'the binding must be plain JSON');

  if (adapter.lookup) {
    const found = await adapter.lookup({ vmId, labels });

    check(
      name,
      found !== null && same(found.binding, binding),
      '`lookup` must find the machine by its labels',
    );

    const other = `kit-${randomUUID()}`;

    check(
      name,
      (await adapter.lookup({ vmId: other, labels: { [VM_LABEL]: other } })) === null,
      '`lookup` must return null for an unknown VM',
    );
  } else {
    const again = await adapter.create({ vmId, labels, machine: MACHINE });

    check(
      name,
      same(again.binding, binding),
      'without `lookup`, a repeated `create` must return the same machine',
    );
  }

  if (simulate.dropCreateAnswer) await checkLostCreate(adapter, simulate);

  return { vmId, binding };
}

async function checkLostCreate(adapter: VMAdapter, simulate: TestVMSimulate): Promise<void> {
  const name = 'lost create answer';
  const vmId = `kit-${randomUUID()}`;
  const labels = { [VM_LABEL]: vmId };
  const before = simulate.machines?.();

  simulate.dropCreateAnswer?.();

  await adapter.create({ vmId, labels, machine: MACHINE }).then(
    () => fail(name, '`dropCreateAnswer` must make the next `create` fail'),
    () => undefined,
  );

  const adopted = adapter.lookup
    ? await adapter.lookup({ vmId, labels })
    : await adapter.create({ vmId, labels, machine: MACHINE });

  check(name, adopted !== null, 'the machine a lost `create` made must be found again');

  if (before !== undefined) {
    check(
      name,
      simulate.machines?.() === before + 1,
      'a lost `create` and its retry must leave one machine',
    );
  }

  await adapter.destroy({ vmId, binding: adopted!.binding });

  if (adapter.lookup) {
    check(
      name,
      (await adapter.lookup({ vmId, labels })) === null,
      '`destroy` must remove the machine',
    );
  }
}

function checkCredentials(
  name: string,
  simulate: TestVMSimulate,
  ref: VMRef,
  expected: Record<string, string>,
) {
  if (!simulate.credentials) return;

  const held = simulate.credentials(ref.binding);

  check(
    name,
    JSON.stringify(held) === JSON.stringify(expected),
    'the host must hold the credentials the last `start` or `resume` sent',
  );
}

async function checkExec(
  adapter: VMAdapter,
  driver: VMDriver,
  ref: VMRef,
  options: Required<Pick<TestVMAdapterOptions, 'timeoutMs'>> & TestVMAdapterOptions,
) {
  const { simulate = {}, timeoutMs } = options;
  const name = 'exec';
  const shell = await run(name, driver, 'echo hello', timeoutMs);

  check(
    name,
    shell.stdout === 'hello\n' && shell.exit.code === 0,
    `a shell string must run, got ${JSON.stringify(shell)}`,
  );

  const argv = await run(name, driver, ['echo', 'two words'], timeoutMs);

  check(name, argv.stdout === 'two words\n', 'argv must pass each word through without a shell');

  const stderr = await run(name, driver, 'echo oops >&2', timeoutMs);

  check(
    name,
    stderr.stderr === 'oops\n' && stderr.stdout === '',
    'stderr must come back on its own stream',
  );

  const failed = await run(name, driver, 'exit 3', timeoutMs);

  check(name, failed.exit.code === 3, 'the exit code must come back');

  const relative = `kit-relative-${randomUUID()}.txt`;

  await driver.files.write({ path: relative, body: new TextEncoder().encode('workspace') });

  const fromShell = await run(name, driver, ['cat', relative], timeoutMs);

  check(name, fromShell.stdout === 'workspace', 'commands and files must use the same directory');

  const retried = randomUUID();

  await driver.exec.start({ execId: retried, command: 'echo hello' });

  let first = await driver.exec.read({ execId: retried, after: 0, waitMs: 500 });

  for (let tries = 0; !first.chunks.length && !first.exit && tries < timeoutMs / 500; tries += 1) {
    first = await driver.exec.read({ execId: retried, after: 0, waitMs: 500 });
  }

  const again = await driver.exec.read({ execId: retried, after: 0 });
  const textOf = (page: typeof first) =>
    page.chunks.map(({ data }) => decoder.decode(data)).join('');

  check(
    'exec retry and re-read',
    textOf(first) !== '' && textOf(again).startsWith(textOf(first)),
    'a read repeated with the same `after` must return the same bytes',
  );

  await driver.exec.start({ execId: retried, command: 'echo hello' });

  const reread = await drain('exec retry and re-read', driver, retried, timeoutMs);

  check(
    'exec retry and re-read',
    reread.stdout === 'hello\n',
    'a repeated `start` must join the session, not run it again',
  );

  const tail = await drain('exec retry and re-read', driver, retried, timeoutMs, reread.next);

  check(
    'exec retry and re-read',
    tail.stdout === '' && tail.exit.code === 0,
    'a read from the end must return no output and the exit',
  );

  const once = `${driver.cwd}/kit-once-${randomUUID()}.txt`;
  const append = { execId: randomUUID(), command: `echo ran >> ${once}` };

  await driver.exec.start(append);
  await drain('exec retry and re-read', driver, append.execId, timeoutMs);
  await driver.exec.start(append);
  await drain('exec retry and re-read', driver, append.execId, timeoutMs);

  const ran = await new Response((await driver.files.read({ path: once })).body).text();

  check(
    'exec retry and re-read',
    ran === 'ran\n',
    'a repeated `start` must not run the command again',
  );

  await driver.files.remove({ path: once });

  const listed = await driver.exec.list();

  check(
    name,
    listed.some(({ execId }) => execId === retried),
    '`list` must include a session',
  );

  const stdin = randomUUID();

  await driver.exec.start({ execId: stdin, command: 'cat', stdin: true });
  await driver.exec.write({ execId: stdin, seq: 0, data: new TextEncoder().encode('piped') });
  await driver.exec.write({ execId: stdin, seq: 0, data: new TextEncoder().encode('piped') });
  await driver.exec.write({ execId: stdin, seq: 1, data: new Uint8Array(), eof: true });

  const piped = await drain('stdin', driver, stdin, timeoutMs);

  check(
    'stdin',
    piped.stdout === 'piped',
    'stdin must reach the command once, even when a write is repeated',
  );

  const slow = randomUUID();

  await driver.exec.start({ execId: slow, command: 'sleep 30', timeoutMs: 200 });

  const timedOut = await drain('timeout', driver, slow, timeoutMs);

  check(
    'timeout',
    timedOut.exit.reason === 'timeout',
    "a command past `timeoutMs` must exit with reason 'timeout'",
  );

  const killed = randomUUID();

  await driver.exec.start({ execId: killed, command: 'sleep 30' });
  await driver.exec.kill({ execId: killed });

  const stopped = await drain('kill', driver, killed, timeoutMs);

  check(
    'kill',
    stopped.exit.reason === 'killed',
    "a killed command must exit with reason 'killed'",
  );

  if (adapter.capabilities.pty) {
    const tty = randomUUID();

    await driver.exec.start({
      execId: tty,
      command: 'cat',
      stdin: true,
      tty: { cols: 80, rows: 24 },
    });

    await driver.exec.resize({ execId: tty, cols: 100, rows: 30 });
    await driver.exec.kill({ execId: tty });
    await drain('pty', driver, tty, timeoutMs);
  }

  if (simulate.loseOutput) {
    const lost = (await run('lost', driver, 'echo dropped', timeoutMs)).execId;

    simulate.loseOutput({ binding: ref.binding, execId: lost });

    const page = await driver.exec.read({ execId: lost, after: 0 });

    check(
      'lost',
      page.lost !== undefined && page.lost.from === 0,
      '`read` must report output the host dropped as `lost`',
    );
  }
}

async function checkPause(
  adapter: VMAdapter,
  ref: VMRef,
  simulate: TestVMSimulate,
  credentials: Record<string, string>,
) {
  if (!adapter.capabilities.pause) return;

  await adapter.pause!(ref);
  await expectState('pause', adapter, ref, 'paused');
  await adapter.resume!({ ...ref, credentials });
  await expectState('pause', adapter, ref, 'running');
  checkCredentials('pause', simulate, ref, credentials);

  await adapter.pause!(ref);
  await adapter.stop(ref);
  await expectState('stopping a paused machine', adapter, ref, 'stopped');

  await adapter.start({ ...ref, credentials });
  await adapter.pause!(ref);
  await adapter.start({ ...ref, credentials });
  await expectState('starting a paused machine', adapter, ref, 'running');
}

async function checkDestroy(adapter: VMAdapter, ref: VMRef) {
  await adapter.start({ ...ref, credentials: {} });

  const driver = await adapter.connect(ref);

  try {
    await adapter.destroy(ref);
    await expectState('destroy', adapter, ref, 'lost');

    const ran = await driver.exec.start({ execId: randomUUID(), command: 'true' }).then(
      () => true,
      () => false,
    );

    check('destroy', !ran, 'a connected driver must fail once its machine is gone');
  } finally {
    await driver.close();
  }
}

async function checkBranch(
  adapter: VMAdapter,
  driver: VMDriver,
  ref: VMRef,
  options: Required<Pick<TestVMAdapterOptions, 'timeoutMs'>>,
) {
  if (!adapter.capabilities.branch) return;

  const name = 'branch';
  const path = `${driver.cwd}/kit-branch-${randomUUID()}.txt`;

  await driver.files.write({ path, body: new TextEncoder().encode('from the source') });

  const vmId = `kit-${randomUUID()}`;
  const { binding } = await adapter.branch!({ source: ref, vmId, labels: { [VM_LABEL]: vmId } });
  const copy = { vmId, binding };

  try {
    await adapter.start({ ...copy, credentials: {} });

    const branched = await adapter.connect(copy);

    try {
      const read = await run(name, branched, ['cat', path], options.timeoutMs);

      check(name, read.stdout === 'from the source', 'a branch must start with the source files');
    } finally {
      await branched.close();
    }
  } finally {
    await adapter.destroy(copy);
  }
}

/** Runs the same cases against any VM adapter, and throws on the first one that fails. */
export async function testVMAdapter(
  adapter: VMAdapter,
  options: TestVMAdapterOptions = {},
): Promise<void> {
  const { simulate = {}, timeoutMs = 10_000 } = options;

  if (options.frogbot) await adapter.init?.({ frogbot: options.frogbot });

  await checkRefusal(adapter);

  const ref = await checkCreate(adapter, simulate);

  try {
    const credentials = { KIT_TOKEN: randomUUID() };

    await adapter.start({ ...ref, branchable: adapter.capabilities.branch, credentials });
    await expectState('start', adapter, ref, 'running');
    checkCredentials('start', simulate, ref, credentials);

    const driver = await adapter.connect(ref);

    try {
      check(
        'connect',
        typeof driver.cwd === 'string' && driver.cwd.startsWith('/'),
        '`cwd` must be an absolute path',
      );

      const seen = await run('placeholder', driver, ['printenv', 'KIT_TOKEN'], timeoutMs);

      checkPlaceholder(adapter, seen.stdout.trim(), credentials.KIT_TOKEN);
      await checkExec(adapter, driver, ref, { ...options, timeoutMs });
      await checkFiles(driver);

      if (adapter.capabilities.watch) await checkWatch(driver);

      if (adapter.capabilities.ports) {
        const endpoint = await driver.endpoint!({ port: 3000, protocol: 'http' });

        check(
          'ports',
          typeof endpoint.url === 'string' && URL.canParse(endpoint.url),
          '`endpoint` must return a URL',
        );
      }

      await checkBranch(adapter, driver, ref, { timeoutMs });
      await checkPause(adapter, ref, simulate, credentials);
    } finally {
      await driver.close();
    }

    if (simulate.restartHost) {
      simulate.restartHost();

      const stale = await adapter.connect(ref);

      try {
        await expectCode('host restart', 'vm.not-running', () =>
          stale.exec.start({ execId: randomUUID(), command: 'true' }),
        );

        await expectCode('host restart', 'vm.not-running', () =>
          stale.files.stat({ path: stale.cwd }),
        );
      } finally {
        await stale.close();
      }

      const again = { KIT_TOKEN: randomUUID() };

      await adapter.start({ ...ref, credentials: again });
      checkCredentials('host restart', simulate, ref, again);
    }

    await adapter.stop(ref);
    await expectState('stop', adapter, ref, 'stopped');

    if (adapter.capabilities.pause) {
      await expectCode('stop', 'vm.not-running', () => adapter.pause!(ref));
    }

    await checkDestroy(adapter, ref);
  } finally {
    await adapter.destroy(ref);
  }

  await adapter.destroy(ref);
  await adapter.destroy({ vmId: ref.vmId, binding: null });
  await expectCode('destroy', 'vm.not-found', () => adapter.start({ ...ref, credentials: {} }));

  if (adapter.lookup) {
    check(
      'destroy',
      (await adapter.lookup({ vmId: ref.vmId, labels: { [VM_LABEL]: ref.vmId } })) === null,
      '`destroy` must remove the machine',
    );
  }
}
