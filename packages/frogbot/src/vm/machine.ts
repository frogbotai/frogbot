import { frogbotError } from '../errors/catalog.js';
import type { VMAdapter, VMCredentials, VMMachine, VMMachineSpec, VMNetwork } from './types.js';

const KEYS = ['image', 'size', 'env', 'network', 'workdir', 'credentials'];

const SIZES = ['cpus', 'memoryMb', 'diskGb'];

const CREDENTIAL_KEYS = ['hosts', 'inVm'];

function invalid(message: string): never {
  throw frogbotError('vm.invalid', message);
}

function record(value: unknown, name: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    invalid(`\`${name}\` must be an object.`);
  }

  return value as Record<string, unknown>;
}

function onlyKeys(value: Record<string, unknown>, keys: string[], name: string): void {
  const unknown = Object.keys(value).find((key) => !keys.includes(key));

  if (unknown) invalid(`\`${name}\` has no option '${unknown}'. It takes ${keys.join(', ')}.`);
}

function isHosts(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((host) => typeof host === 'string' && host !== '');
}

/** Checks a `network` a caller asked for. */
export function checkNetwork(value: unknown, name: string): asserts value is VMNetwork {
  if (value === 'open' || value === 'none' || isHosts(value)) return;

  invalid(`\`${name}\` must be 'open', 'none' or a list of hosts.`);
}

/** Checks the machine a caller asked for, and fills in nothing: the adapter has its own defaults. */
export function machineOf(value: VMMachine | undefined): VMMachine {
  if (value === undefined) return {};

  const machine = record(value, 'machine');

  onlyKeys(machine, KEYS, 'machine');

  for (const key of ['image', 'workdir']) {
    if (machine[key] !== undefined && (typeof machine[key] !== 'string' || !machine[key])) {
      invalid(`\`machine.${key}\` must be a string.`);
    }
  }

  if (machine.size !== undefined) {
    const size = record(machine.size, 'machine.size');

    onlyKeys(size, SIZES, 'machine.size');

    for (const [key, amount] of Object.entries(size)) {
      if (amount !== undefined && (!Number.isSafeInteger(amount) || (amount as number) < 1)) {
        invalid(`\`machine.size.${key}\` must be a whole number above 0.`);
      }
    }
  }

  if (machine.env !== undefined) {
    const env = record(machine.env, 'machine.env');

    if (!Object.values(env).every((each) => typeof each === 'string')) {
      invalid('`machine.env` must map names to string values.');
    }
  }

  if (machine.network !== undefined) checkNetwork(machine.network, 'machine.network');

  if (machine.credentials !== undefined) {
    for (const [name, each] of Object.entries(record(machine.credentials, 'machine.credentials'))) {
      const credential = record(each, `machine.credentials.${name}`);

      onlyKeys(credential, CREDENTIAL_KEYS, `machine.credentials.${name}`);

      if (!isHosts(credential.hosts) || credential.hosts.length === 0) {
        invalid(`\`machine.credentials.${name}.hosts\` must list the hosts that may receive it.`);
      }

      if (credential.inVm !== undefined && typeof credential.inVm !== 'boolean') {
        invalid(`\`machine.credentials.${name}.inVm\` must be a boolean.`);
      }

      if (name in ((machine.env as object | undefined) ?? {})) {
        invalid(`\`${name}\` is in both \`machine.env\` and \`machine.credentials\`.`);
      }
    }
  }

  return value;
}

/** The machine as an adapter gets it: `network` is set, and lets the machine reach its credentials' hosts. */
export function specOf(machine: VMMachine): VMMachineSpec {
  const network = machine.network ?? 'none';

  if (network === 'open') return { ...machine, network };

  const hosts = new Set([
    ...(network === 'none' ? [] : network),
    ...Object.values(machine.credentials ?? {}).flatMap((credential) => credential.hosts),
  ]);

  return { ...machine, network: hosts.size > 0 ? [...hosts] : 'none' };
}

/** Refuses a machine whose credentials the adapter would put inside the VM without the caller allowing it. */
export function requireHiddenCredentials(adapter: VMAdapter, machine: VMMachine): void {
  if (adapter.capabilities.credentials === 'host') return;

  const exposed = Object.entries(machine.credentials ?? {}).find(([, { inVm }]) => !inVm);

  if (!exposed) return;

  throw frogbotError(
    'vm.unsupported',
    `The '${adapter.name}' VM adapter can't keep '${exposed[0]}' out of the VM, where the agent could read it. Set \`inVm: true\` on it to allow that.`,
  );
}

/** Checks the credential values of a `start` or `resume` against the names the machine declares. */
export function credentialsOf(value: VMCredentials | undefined, machine: VMMachine): VMCredentials {
  if (value === undefined) return {};

  const values = record(value, 'credentials');

  if (!Object.values(values).every((each) => typeof each === 'string')) {
    invalid('`credentials` must map names to string values.');
  }

  const undeclared = Object.keys(values).find(
    (name) => !Object.hasOwn(machine.credentials ?? {}, name),
  );

  if (undeclared) {
    throw frogbotError(
      'vm.credential-undeclared',
      `This VM's machine doesn't declare the credential '${undeclared}'.`,
    );
  }

  return value;
}
