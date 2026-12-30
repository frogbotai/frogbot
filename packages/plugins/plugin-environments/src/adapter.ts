import { type FrogBot, frogbotError, type FrogBotRequest, isFrogBotError } from 'frogbot';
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

import {
  hasSetup,
  machineFor,
  repositoryPlan,
  setupNetwork,
  validateEnvironment,
} from './config.js';
import type { resolveSavedEnvironment } from './saved/store.js';
import {
  cloneCommand,
  gitAuthCommand,
  gitAuthorCommand,
  masked,
  masker,
  runningStep,
  runStep,
  startScript,
} from './scripts.js';
import { setupStore } from './setups.js';
import type { Environment } from './types.js';
import { lookUpValues } from './values.js';

type StartArgs = Parameters<VMAdapter['start']>[0];

/**
 * Wraps the app's VM adapter so VMs made from an environment get its machine, its credential values on every start
 * and resume, and its clone, setup and start scripts. Whether a VM's setup ran is kept outside the VM.
 */
export function environmentsAdapter({
  adapter: inner,
  environments,
  resolve,
}: {
  adapter: VMAdapter;
  environments: Map<string, Environment>;
  resolve?: typeof resolveSavedEnvironment;
}): VMAdapter {
  let app: FrogBot | undefined;
  const preparing = new Map<string, Promise<void>>();

  function frogbot(): FrogBot {
    if (!app) {
      throw new Error('[plugin-environments] The VM adapter was used before FrogBot started.');
    }

    return app;
  }

  const setups = setupStore(frogbot);

  async function lookup(
    name: string,
    request: () => FrogBotRequest | Promise<FrogBotRequest>,
  ): Promise<Environment | undefined> {
    const configured = environments.get(name);

    if (configured || !resolve) return configured;

    const environment = await resolve({ name, req: await request() });

    if (environment === undefined) return;

    if (environment?.name !== name) {
      throw frogbotError(
        'vm.invalid',
        `The saved environment must match the requested name '${name}'.`,
      );
    }

    try {
      validateEnvironment(environment);
    } catch (error) {
      throw frogbotError(
        'vm.invalid',
        error instanceof Error ? error.message : 'Invalid environment.',
      );
    }

    return environment;
  }

  async function loaded(vmId: string) {
    const vm = await frogbot().vm.get({ id: vmId });
    let request: Promise<FrogBotRequest> | undefined;
    const req = () => (request ??= frogbot().createRequest(vm.owner ? { user: vm.owner } : {}));

    if (!vm.environment) return { vm, req };

    const environment = await lookup(vm.environment, req);

    if (!environment) {
      throw frogbotError(
        'vm.invalid',
        resolve
          ? `The environment '${vm.environment}' is unavailable. Check access or restore the saved version to start this VM.`
          : `VM '${vmId}' was made from the environment '${vm.environment}', which the config no longer has. Add '${vm.environment}' back to start it again.`,
      );
    }

    return { vm, environment, req };
  }

  async function valuesFor(vmId: string, credentials: VMCredentials): Promise<VMCredentials> {
    const { environment, req, vm } = await loaded(vmId);

    return environment
      ? { ...credentials, ...(await lookUpValues({ environment, frogbot: frogbot(), req, vm })) }
      : credentials;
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

    const mask = masker(values);
    const setup = await setups.get(args.vmId);
    const { state } = await masked(mask, () => inner.inspect(ref));
    const cold = state !== 'running';

    const needsSetup = hasSetup(environment) && !setup.ready;
    const prepared = !needsSetup && setup.failure === null;

    if (!cold && (prepared || args.network !== undefined)) {
      await masked(mask, () => inner.start({ ...args, credentials: values }));

      if (prepared) return;
    }

    if (state === 'paused' && prepared && args.network !== undefined) {
      await masked(mask, () => inner.start({ ...args, credentials: values }));

      return;
    }

    if (state === 'paused' && prepared && inner.resume) {
      const awake = await masked(mask, () => inner.resume!({ ...ref, credentials: values })).then(
        () => true,
        (error: unknown) => {
          if (isFrogBotError(error, 'vm.not-running')) return false;

          throw error;
        },
      );

      if (awake) return;
    }

    const { repositories, credentials } = repositoryPlan(environment);
    const agent = args.network ?? specOf(vm.machine).network;
    const setupSpec = specOf({ ...vm.machine, network: setupNetwork(environment) }).network;
    let driver: VMDriver | undefined;

    const connect = async () =>
      (driver ??= await inner.connect({
        ...ref,
        ...(vm.machine.workdir ? { workdir: vm.machine.workdir } : {}),
      }));

    async function step(kind: string, command: string, join?: string): Promise<void> {
      await runStep({
        command,
        driver: await connect(),
        ...(join && { join }),
        kind,
        mask,
        ...(args.signal ? { signal: args.signal } : {}),
      });
    }

    async function boot(network: VMNetwork): Promise<void> {
      const current = await inner.inspect(ref);

      if (current.state === 'running' || current.state === 'paused') await inner.stop(ref);

      await driver?.close();
      driver = undefined;

      await inner.start({ ...args, credentials: values, network });

      if (repositories.length) {
        const commands = [gitAuthorCommand(repositories[0])];

        for (const repo of repositories) {
          const auth = credentials.get(new URL(repo.url).host);
          if (auth && Object.hasOwn(values, auth.key)) {
            commands.push(gitAuthCommand(repo, auth.key));
          }
        }

        await step('git', commands.join(' && '));
      }
    }

    try {
      if (needsSetup) {
        const running = cold ? undefined : await runningStep(await connect());

        if (!running) await boot(setupSpec);

        if (repositories.length && running?.kind !== 'setup') {
          await step('clone', repositories.map(cloneCommand).join(' && '), running?.execId);
        }

        if (environment.scripts?.setup) {
          await step(
            'setup',
            environment.scripts.setup,
            running?.kind === 'setup' ? running.execId : undefined,
          );
        }
      }

      await boot(agent);

      if (needsSetup || setup.failure !== null) {
        await setups.set(args.vmId, { ready: setup.ready || needsSetup, failure: null });
      }

      if (environment.scripts?.start) {
        await startScript(await connect(), environment.scripts.start);
      }
    } catch (error) {
      const reason = mask(error instanceof Error ? error.message : String(error));

      const retryable = isFrogBotError(error) && error.retryable;

      await setups.set(args.vmId, { failure: reason });

      const stopped = await inner.stop({ vmId: ref.vmId, binding: ref.binding }).then(
        () => true,
        () => false,
      );

      if (retryable && stopped) await setups.set(args.vmId, { failure: null });

      await frogbot()
        .vm.inspect({ id: args.vmId })
        .catch(() => undefined);

      if (retryable) return await masked(mask, () => Promise.reject(error));

      throw frogbotError('vm.start-failed', { detail: reason, data: { vmId: args.vmId } });
    } finally {
      await driver?.close();
    }
  }

  async function start(args: StartArgs): Promise<void> {
    const { environment, req, vm } = await loaded(args.vmId);

    if (!environment) return inner.start(args);

    const values = {
      ...args.credentials,
      ...(await lookUpValues({ environment, frogbot: frogbot(), req, vm })),
    };

    if (!hasSetup(environment) && !environment.scripts?.start) {
      return masked(masker(values), () => inner.start({ ...args, credentials: values }));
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
    async machineFor({ environment: name, req }) {
      const environment = await lookup(name, () => req);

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

      return inner.create({
        ...args,
        machine: {
          ...args.machine,
          network: specOf({ ...args.machine, network: setupNetwork(environment) }).network,
        },
      });
    },
    ...(inner.lookup ? { lookup: inner.lookup } : {}),
    async inspect(args) {
      const { failure } = await setups.get(args.vmId);

      if (failure === null) return inner.inspect(args);

      const current = await inner.inspect(args).catch(() => undefined);

      return current?.state === 'lost' ? current : { state: 'failed', reason: failure };
    },
    start,
    stop: inner.stop,
    async destroy(args) {
      await inner.destroy(args);
      await setups.forget(args.vmId);
    },
    ...(inner.pause ? { pause: inner.pause } : {}),
    ...(inner.resume
      ? {
          async resume(args: Parameters<NonNullable<VMAdapter['resume']>>[0]) {
            const values = await valuesFor(args.vmId, args.credentials);

            await masked(masker(values), () => inner.resume!({ ...args, credentials: values }));
          },
        }
      : {}),
    ...(inner.branch
      ? {
          async branch(args: Parameters<NonNullable<VMAdapter['branch']>>[0]) {
            const { ready } = await setups.get(args.source.vmId);

            if (ready) await setups.set(args.vmId, { ready });

            return inner.branch!(args);
          },
        }
      : {}),
    connect: inner.connect,
  };
}
