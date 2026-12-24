import { type FrogBot, frogbotError } from 'frogbot';
import {
  requireEnforceable,
  specOf,
  type VM,
  type VMAdapter,
  type VMCredentials,
  type VMDriver,
  type VMNetwork,
  type VMRef,
} from 'frogbot/vm';

import { hasSetup, machineFor, repoCredential, setupNetwork } from './config.js';
import { cloneCommand, isReady, markReady, masker, runStep, startScript } from './scripts.js';
import type { Environment } from './types.js';
import { lookUpValues } from './values.js';

type Phase = 'agent' | 'setup';

type StartArgs = Parameters<VMAdapter['start']>[0];

/**
 * Wraps the app's VM adapter so VMs made from an environment get its machine, its credential values on every start
 * and resume, and its clone, setup and start scripts.
 */
export function environmentsAdapter({
  adapter: inner,
  environments,
}: {
  adapter: VMAdapter;
  environments: Map<string, Environment>;
}): VMAdapter {
  let app: FrogBot | undefined;
  const phases = new Map<string, Phase>();
  const failures = new Map<string, string>();
  const preparing = new Map<string, Promise<void>>();

  function frogbot(): FrogBot {
    if (!app) {
      throw new Error('[plugin-environments] The VM adapter was used before FrogBot started.');
    }

    return app;
  }

  async function loaded(vmId: string): Promise<{ vm: VM; environment?: Environment }> {
    const vm = await frogbot().vm.get({ id: vmId });
    const environment = vm.environment ? environments.get(vm.environment) : undefined;

    return { vm, ...(environment ? { environment } : {}) };
  }

  function setupSpec(vm: VM, environment: Environment): VMNetwork {
    return specOf({ ...vm.machine, network: setupNetwork(environment) }).network;
  }

  async function prepare({
    args,
    environment,
    values,
    vm,
  }: {
    args: StartArgs;
    environment: Environment;
    values: VMCredentials;
    vm: VM;
  }): Promise<void> {
    const ref: VMRef = {
      vmId: args.vmId,
      binding: args.binding,
      ...(args.signal ? { signal: args.signal } : {}),
    };

    const agent = args.network ?? specOf(vm.machine).network;
    const networks: Record<Phase, VMNetwork> = { agent, setup: setupSpec(vm, environment) };
    const mask = masker(values);
    let driver: VMDriver | undefined;

    const connect = async () =>
      (driver ??= await inner.connect({
        ...ref,
        ...(vm.machine.workdir ? { workdir: vm.machine.workdir } : {}),
      }));

    async function boot(phase: Phase): Promise<void> {
      const { state } = await inner.inspect(ref);

      if (state === 'running' || state === 'paused') await inner.stop(ref);

      await driver?.close();
      driver = undefined;

      await inner.start({
        ...ref,
        ...(args.branchable === undefined ? {} : { branchable: args.branchable }),
        credentials: values,
        network: networks[phase],
      });

      phases.set(args.vmId, phase);
    }

    try {
      const cold = (await inner.inspect(ref)).state !== 'running';
      let booted = false;

      if (cold) {
        await boot(phases.get(args.vmId) === 'setup' ? 'setup' : 'agent');
        booted = true;
      } else if (args.network !== undefined) {
        await inner.start({ ...args, credentials: values });
      }

      if (hasSetup(environment) && !(await isReady(await connect()))) {
        if (phases.get(args.vmId) !== 'setup') await boot('setup');

        if (environment.repo) {
          await runStep({
            command: cloneCommand(environment.repo, repoCredential(environment) !== undefined),
            driver: await connect(),
            kind: 'clone',
            mask,
            ...(args.signal ? { signal: args.signal } : {}),
          });
        }

        if (environment.scripts?.setup) {
          await runStep({
            command: environment.scripts.setup,
            driver: await connect(),
            kind: 'setup',
            mask,
            ...(args.signal ? { signal: args.signal } : {}),
          });
        }

        await boot('agent');
        await markReady(await connect());
        booted = true;
      }

      if (booted && environment.scripts?.start) {
        await startScript(await connect(), environment.scripts.start);
      }

      failures.delete(args.vmId);
    } catch (error) {
      const reason = mask(error instanceof Error ? error.message : String(error));

      failures.set(args.vmId, reason);
      await inner.stop(ref).catch(() => undefined);
      phases.delete(args.vmId);

      await frogbot()
        .vm.inspect({ id: args.vmId })
        .catch(() => undefined);

      throw frogbotError(
        'vm.failed',
        `VM '${args.vmId}' couldn't start its environment: ${reason}`,
      );
    } finally {
      await driver?.close();
    }
  }

  async function start(args: StartArgs): Promise<void> {
    const { environment, vm } = await loaded(args.vmId);

    if (!environment) return inner.start(args);

    const values = {
      ...args.credentials,
      ...(await lookUpValues({ environment, frogbot: frogbot(), vm })),
    };

    if (!hasSetup(environment) && !environment.scripts?.start) {
      await inner.start({ ...args, credentials: values });

      return;
    }

    const running = preparing.get(args.vmId);

    if (running) return running;

    const attempt = prepare({ args, environment, values, vm });

    preparing.set(args.vmId, attempt);

    try {
      await attempt;
    } finally {
      preparing.delete(args.vmId);
    }
  }

  return {
    name: inner.name,
    capabilities: inner.capabilities,
    ...(inner.access ? { access: inner.access } : {}),
    async init(args) {
      app = args.frogbot;
      await inner.init?.(args);
    },
    machineFor({ environment: name }) {
      const environment = environments.get(name);

      if (!environment) {
        throw frogbotError(
          'vm.invalid',
          `There is no environment '${name}'. Defined: ${[...environments.keys()].join(', ') || 'none'}.`,
        );
      }

      const machine = machineFor(environment);

      if (hasSetup(environment)) {
        requireEnforceable(
          inner,
          specOf({ ...machine, network: setupNetwork(environment) }).network,
        );
      }

      return machine;
    },
    async create(args) {
      const { environment } = await loaded(args.vmId);

      if (!environment || !hasSetup(environment)) return inner.create(args);

      const created = await inner.create({
        ...args,
        machine: {
          ...args.machine,
          network: specOf({ ...args.machine, network: setupNetwork(environment) }).network,
        },
      });

      phases.set(args.vmId, 'setup');

      return created;
    },
    ...(inner.lookup ? { lookup: inner.lookup } : {}),
    async inspect(args) {
      const failure = failures.get(args.vmId);

      return failure === undefined ? inner.inspect(args) : { state: 'failed', reason: failure };
    },
    start,
    stop: inner.stop,
    async destroy(args) {
      await inner.destroy(args);
      phases.delete(args.vmId);
      failures.delete(args.vmId);
    },
    ...(inner.pause ? { pause: inner.pause } : {}),
    ...(inner.resume
      ? {
          async resume(args: Parameters<NonNullable<VMAdapter['resume']>>[0]) {
            const { environment, vm } = await loaded(args.vmId);
            const values = environment
              ? {
                  ...args.credentials,
                  ...(await lookUpValues({ environment, frogbot: frogbot(), vm })),
                }
              : args.credentials;

            await inner.resume!({ ...args, credentials: values });
          },
        }
      : {}),
    ...(inner.branch ? { branch: inner.branch } : {}),
    connect: inner.connect,
  };
}
