import { frogbotError } from '../errors/catalog.js';
import type {
  VMAdapter,
  VMCredentials,
  VMHostRule,
  VMMachine,
  VMMachineSpec,
  VMNetwork,
} from './types.js';

const KEYS = ['image', 'size', 'env', 'network', 'workdir', 'credentials'];

const SIZES = ['cpus', 'memoryMb', 'diskGb'];

const CREDENTIAL_KEYS = ['hosts', 'inVm'];

const RULE_KEYS = ['host', 'methods', 'paths', 'git'];

const METHODS = ['get', 'get-post', 'all'];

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

/** The host a rule is for. */
export function ruleHost(rule: VMHostRule): string {
  return typeof rule === 'string' ? rule : rule.host;
}

function isStrings(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((each) => typeof each === 'string' && each !== '');
}

function checkRule(value: unknown, name: string): void {
  if (typeof value === 'string' && value !== '') return;

  const rule = record(value, name);

  onlyKeys(rule, RULE_KEYS, name);

  if (typeof rule.host !== 'string' || !rule.host) invalid(`\`${name}.host\` must be a host name.`);

  if (rule.methods !== undefined && !METHODS.includes(rule.methods as string)) {
    invalid(`\`${name}.methods\` must be 'get', 'get-post' or 'all'.`);
  }

  if (rule.paths !== undefined) {
    if (!isStrings(rule.paths) || rule.paths.some((path) => !path.startsWith('/'))) {
      invalid(`\`${name}.paths\` must list path prefixes that start with '/'.`);
    }
  }

  if (rule.git !== undefined) {
    const git = record(rule.git, `${name}.git`);

    onlyKeys(git, ['pushRefs'], `${name}.git`);

    if (!isStrings(git.pushRefs)) {
      invalid(`\`${name}.git.pushRefs\` must list the refs a push may update.`);
    }

    if (rule.methods === 'get') {
      invalid(
        `\`${name}\` allows only GET on the git host '${rule.host}', but git fetch and push need POST. Use 'get-post'.`,
      );
    }
  }
}

/** Checks a `network` a caller asked for. */
export function checkNetwork(value: unknown, name: string): asserts value is VMNetwork {
  if (value === 'open' || value === 'none') return;

  if (!Array.isArray(value)) invalid(`\`${name}\` must be 'open', 'none' or a list of hosts.`);

  value.forEach((rule, index) => checkRule(rule, `${name}[${index}]`));

  const rules = value as VMHostRule[];

  for (const limited of rules.filter(isLimited)) {
    const host = plainHost(limited.host);
    const lifting = rules.find((rule) => {
      const other = plainHost(ruleHost(rule));

      return !isLimited(rule) && other !== host && covers(other, host);
    });

    if (lifting) {
      invalid(
        `\`${name}\` allows all of '${ruleHost(lifting)}', which lifts the limits on '${limited.host}'. Remove one of the two rules.`,
      );
    }
  }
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

      if (!isStrings(credential.hosts) || credential.hosts.length === 0) {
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

const LIMITS = [
  {
    capability: 'methods',
    label: 'methods',
    set: (rule: Exclude<VMHostRule, string>) => (rule.methods ?? 'all') !== 'all',
  },
  {
    capability: 'paths',
    label: 'paths',
    set: (rule: Exclude<VMHostRule, string>) => rule.paths !== undefined,
  },
  {
    capability: 'gitPushRefs',
    label: 'git.pushRefs',
    set: (rule: Exclude<VMHostRule, string>) => rule.git !== undefined,
  },
] as const;

function isLimited(rule: VMHostRule): rule is Exclude<VMHostRule, string> {
  return typeof rule !== 'string' && LIMITS.some(({ set }) => set(rule));
}

function covers(wildcard: string, host: string): boolean {
  return wildcard.startsWith('*.') && host.endsWith(wildcard.slice(1));
}

function overlaps(a: string, b: string): boolean {
  return covers(a, b) || covers(b, a);
}

function plainHost(host: string): string {
  return host.toLowerCase().replace(/:443$/, '').replace(/\.$/, '');
}

function withoutLifted(rules: readonly VMHostRule[]): VMHostRule[] {
  const limited = new Set(rules.filter(isLimited).map((rule) => plainHost(rule.host)));

  return rules.filter((rule) => isLimited(rule) || !limited.has(plainHost(ruleHost(rule))));
}

/** The machine as an adapter gets it: `network` is set, and lets the machine reach its credentials' hosts. */
export function specOf(machine: VMMachine): VMMachineSpec {
  const network = machine.network ?? 'none';

  if (network === 'open') return { ...machine, network };

  const rules = network === 'none' ? [] : withoutLifted(network);
  const named = new Set(rules.map((rule) => plainHost(ruleHost(rule))));
  const credentialHosts = new Set(
    Object.values(machine.credentials ?? {}).flatMap((credential) => credential.hosts),
  );

  for (const host of credentialHosts) {
    if (named.has(plainHost(host))) continue;

    const limited = rules.find(
      (rule) => isLimited(rule) && overlaps(plainHost(host), plainHost(rule.host)),
    );

    if (limited) {
      invalid(
        `The credential host '${host}' overlaps the limited rule for '${ruleHost(limited)}', and would lift its limits. Name the rule's host exactly in the credential instead.`,
      );
    }
  }

  const added = [...credentialHosts].filter((host) => !named.has(plainHost(host)));
  const merged = [...rules, ...added];

  return { ...machine, network: merged.length > 0 ? merged : 'none' };
}

/** Refuses host rule limits the adapter can't enforce, so a rule is never silently widened. */
export function requireEnforceable(
  adapter: Pick<VMAdapter, 'capabilities' | 'name'>,
  network: VMNetwork,
): void {
  if (!Array.isArray(network)) return;

  for (const rule of network) {
    if (typeof rule === 'string') continue;

    const missing = LIMITS.find(
      ({ capability, set }) => set(rule) && !adapter.capabilities.network[capability],
    );

    if (missing) {
      throw frogbotError(
        'vm.unsupported',
        `The '${adapter.name}' VM adapter can't enforce \`${missing.label}\` on '${rule.host}'. Allow the whole host, or use an adapter that enforces it.`,
      );
    }
  }
}

/** Refuses a credential host on a port the adapter can't send credentials to. A host without a port is on 443. */
export function requireCredentialPorts(
  adapter: Pick<VMAdapter, 'capabilities' | 'name'>,
  machine: VMMachine,
): void {
  const ports = adapter.capabilities.network.credentialPorts;

  if (!ports) return;

  for (const [name, { hosts }] of Object.entries(machine.credentials ?? {})) {
    const host = hosts.find((each) => !ports.includes(Number(/:(\d+)$/.exec(each)?.[1] ?? 443)));

    if (host === undefined) continue;

    throw frogbotError(
      'vm.unsupported',
      `The '${adapter.name}' VM adapter sends credentials only to port ${ports.join(' or ')}, so '${name}' can't go to '${host}'.`,
    );
  }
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
