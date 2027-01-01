import type { AgentConfig } from '../agents/types.js';
import type { CollectionConfig } from '../collections/config/types.js';
import { VMS_SLUG, vmsCollection } from './collection.js';
import type { VMAdapter } from './types.js';

const METHODS = ['create', 'inspect', 'start', 'stop', 'destroy', 'connect'] as const;

const OPTIONAL = ['init', 'lookup', 'pause', 'resume', 'branch', 'machineFor'] as const;

const FLAGS = ['branch', 'pty', 'ports', 'watch'] as const;

function fail(message: string): never {
  throw new Error(`[frogbot] vm: ${message}`);
}

function isFunction(value: unknown): boolean {
  return typeof value === 'function';
}

function checkCapabilities(vm: VMAdapter): void {
  const { capabilities } = vm;

  if (typeof capabilities !== 'object' || capabilities === null) {
    fail('the adapter must define `capabilities`');
  }

  if (![false, 'memory', 'disk'].includes(capabilities.pause)) {
    fail("`capabilities.pause` must be false, 'memory' or 'disk'");
  }

  for (const flag of FLAGS) {
    if (typeof capabilities[flag] !== 'boolean') fail(`\`capabilities.${flag}\` must be a boolean`);
  }

  if (!['env', 'host'].includes(capabilities.credentials)) {
    fail("`capabilities.credentials` must be 'host' or 'env'");
  }

  const { network } = capabilities;

  if (
    typeof network !== 'object' ||
    network === null ||
    !['methods', 'paths', 'gitPushRefs'].every(
      (limit) => typeof network[limit as keyof typeof network] === 'boolean',
    )
  ) {
    fail('`capabilities.network` must give `methods`, `paths` and `gitPushRefs` as booleans');
  }

  if (
    network.credentialPorts !== undefined &&
    (!Array.isArray(network.credentialPorts) ||
      !network.credentialPorts.every(
        (port) => Number.isSafeInteger(port) && port > 0 && port < 65_536,
      ))
  ) {
    fail('`capabilities.network.credentialPorts` must list port numbers');
  }

  if (capabilities.pause && (!vm.pause || !vm.resume)) {
    fail('an adapter that can pause must define `pause` and `resume`');
  }

  if (capabilities.branch && !vm.branch) fail('an adapter that can branch must define `branch`');
}

function checkAdapter(vm: VMAdapter): void {
  if (typeof vm !== 'object' || vm === null) {
    fail('must be a VM adapter, such as `smolvmAdapter()`');
  }

  if (typeof vm.name !== 'string' || !vm.name) fail('the adapter must have a `name`');

  for (const method of METHODS) {
    if (!isFunction(vm[method])) fail(`the adapter must define \`${method}\``);
  }

  for (const method of OPTIONAL) {
    if (vm[method] !== undefined && !isFunction(vm[method])) {
      fail(`\`${method}\` must be a function`);
    }
  }

  for (const kind of ['read', 'write'] as const) {
    if (vm.access?.[kind] !== undefined && !isFunction(vm.access[kind])) {
      fail(`\`access.${kind}\` must be a function`);
    }
  }

  checkCapabilities(vm);
}

/** Refuses an agent's `environment` when nothing in the app defines environments. */
export function checkAgentEnvironments(agents: readonly AgentConfig[], vm?: VMAdapter): void {
  if (vm?.machineFor) return;

  const agent = agents.find(({ environment }) => environment !== undefined);

  if (agent) {
    throw new Error(
      `[frogbot] Agent '${agent.slug}' sets \`environment\`, but nothing in the app defines environments: ${vm ? 'the VM adapter has no `machineFor`' : 'the app has no `vm` adapter'}.`,
    );
  }
}

/** Checks the root `vm` adapter and returns the hidden `vms` collection. */
export function sanitizeVM({
  collections,
  vm,
}: {
  collections: readonly CollectionConfig[];
  vm: VMAdapter;
}): CollectionConfig {
  checkAdapter(vm);

  if (collections.some(({ slug }) => slug === VMS_SLUG)) {
    fail(`collection slug '${VMS_SLUG}' is reserved for VMs`);
  }

  return vmsCollection();
}
