import { randomUUID } from 'node:crypto';

import { frogbotError } from '../errors/catalog.js';
import type { FrogBot } from '../frogbot.js';
import { untilAborted } from '../utilities/untilAborted.js';
import type { VMOperationKind } from './access.js';
import { connectVM } from './drivers.js';
import { bound, loadVM, requireAdapter, requireCapability } from './run.js';
import type { FrogBotVM, VMCapabilities, VMDriver, VMExecEvent, VMTargetArgs } from './types.js';

const RUN_WAIT_MS = 1_000;

type Rest<A> = Omit<A, keyof VMTargetArgs>;

function split<A extends VMTargetArgs>(args: A): { call: VMTargetArgs; rest: Rest<A> } {
  const { id, overrideAccess, req, user, ...rest } = args;

  return {
    call: {
      id,
      ...(overrideAccess === undefined ? {} : { overrideAccess }),
      ...(req === undefined ? {} : { req }),
      ...(user === undefined ? {} : { user }),
    },
    rest,
  };
}

function unsupported(name: string, what: string): never {
  throw frogbotError('vm.unsupported', `The '${name}' VM driver doesn't support \`${what}\`.`);
}

/** The VM's connected driver, after the same access check as a Local API call of `kind`. */
export async function connectedDriver({
  frogbot,
  call,
  kind,
  capability,
}: {
  frogbot: FrogBot;
  call: VMTargetArgs;
  kind: VMOperationKind;
  capability?: keyof VMCapabilities;
}): Promise<VMDriver> {
  if (capability) requireCapability(requireAdapter(frogbot), capability);

  const loaded = await loadVM({ args: call, frogbot, kind });
  const { ref, vm } = await bound({ ...loaded, kind });
  const { workdir } = vm.machine;

  return connectVM({ adapter: loaded.adapter, frogbot, ref, ...(workdir ? { workdir } : {}) });
}

/** The Local API calls that reach a VM's driver: exec sessions, files and endpoints. */
export function createVMDriverAPI(
  frogbot: FrogBot,
): Pick<FrogBotVM, 'endpoint' | 'exec' | 'files'> {
  const driverOf = (call: VMTargetArgs, kind: VMOperationKind, capability?: keyof VMCapabilities) =>
    connectedDriver({ frogbot, call, kind, ...(capability ? { capability } : {}) });

  function on<A extends VMTargetArgs, R>(
    kind: VMOperationKind,
    run: (driver: VMDriver, rest: Rest<A>) => Promise<R>,
    capability?: keyof VMCapabilities | ((rest: Rest<A>) => keyof VMCapabilities | undefined),
  ): (args: A) => Promise<R> {
    return async (args) => {
      const { call, rest } = split(args);
      const needs = typeof capability === 'function' ? capability(rest) : capability;

      return run(await driverOf(call, kind, needs), rest);
    };
  }

  async function* run(
    args: Parameters<FrogBotVM['exec']['run']>[0],
  ): AsyncGenerator<VMExecEvent, void, undefined> {
    const { call, rest } = split(args);
    const { execId = randomUUID(), signal, ...start } = rest;
    const driver = await untilAborted(
      driverOf(call, 'write', start.tty ? 'pty' : undefined),
      signal,
    );

    signal?.throwIfAborted();

    const starting = driver.exec.start({ execId, ...start });
    const kill = () =>
      void starting.then(() => driver.exec.kill({ execId })).catch(() => undefined);

    signal?.addEventListener('abort', kill, { once: true });

    try {
      await untilAborted(starting, signal);

      let after = 0;

      for (;;) {
        signal?.throwIfAborted();

        const page = await driver.exec.read({
          execId,
          after,
          waitMs: RUN_WAIT_MS,
          ...(signal ? { signal } : {}),
        });

        if (page.lost) yield { type: 'lost', ...page.lost };

        for (const { data, stream } of page.chunks) yield { type: 'output', stream, data };

        after = page.next;

        if (page.exit) {
          yield { type: 'exit', ...page.exit };

          return;
        }
      }
    } finally {
      signal?.removeEventListener('abort', kill);
    }
  }

  return {
    exec: {
      start: on(
        'write',
        (driver, rest) => driver.exec.start(rest),
        (rest) => (rest.tty ? 'pty' : undefined),
      ),
      read: on('read', (driver, rest) => driver.exec.read(rest)),
      write: on('write', (driver, rest) => driver.exec.write(rest)),
      resize: on('write', (driver, rest) => driver.exec.resize(rest), 'pty'),
      kill: on('write', (driver, rest) => driver.exec.kill(rest)),
      list: on('read', (driver) => driver.exec.list()),
      run,
    },
    files: {
      stat: on('read', (driver, rest) => driver.files.stat(rest)),
      list: on('read', (driver, rest) => driver.files.list(rest)),
      read: on('read', (driver, rest) => driver.files.read(rest)),
      write: on('write', (driver, rest) => driver.files.write(rest)),
      remove: on('write', (driver, rest) => driver.files.remove(rest)),
      move: on('write', (driver, rest) => driver.files.move(rest)),
      mkdir: on('write', (driver, rest) => driver.files.mkdir(rest)),
      watch: (args) => {
        const { call, rest } = split(args);

        return (async function* () {
          const driver = await driverOf(call, 'read', 'watch');

          if (!driver.files.watch) unsupported(requireAdapter(frogbot).name, 'files.watch');

          yield* driver.files.watch(rest);
        })();
      },
    },
    endpoint: on(
      'write',
      (driver, rest) => {
        if (!driver.endpoint) unsupported(requireAdapter(frogbot).name, 'endpoint');

        return driver.endpoint(rest);
      },
      'ports',
    ),
  };
}
