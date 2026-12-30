import type { AgentConfig } from 'frogbot';
import { machineOf, specOf, type VMMachine, type VMNetwork } from 'frogbot/vm';

import { resolveRepositories } from './repositories.js';
import type {
  Environment,
  EnvironmentCredential,
  EnvironmentCredentialSource,
  EnvironmentEnvSource,
} from './types.js';

/** The credential the plugin declares for a `repo` clone: the base64 `x-access-token:<token>` pair git sends. */
export const GIT_CREDENTIAL = 'FROGBOT_GIT_BASIC';

/**
 * Package registries and git hosts, the agent's network when an environment sets no `network.agent`. Spread it into
 * your own list to extend it.
 */
export const trustedHosts: readonly string[] = [
  'registry.npmjs.org',
  'registry.yarnpkg.com',
  'repo.yarnpkg.com',
  'pypi.org',
  'files.pythonhosted.org',
  'crates.io',
  'index.crates.io',
  'static.crates.io',
  'proxy.golang.org',
  'sum.golang.org',
  'registry-1.docker.io',
  'auth.docker.io',
  'production.cloudflare.docker.com',
  'ghcr.io',
  'pkg-containers.githubusercontent.com',
  'github.com',
  'api.github.com',
  'codeload.github.com',
  'objects.githubusercontent.com',
  'raw.githubusercontent.com',
  'gitlab.com',
  'registry.gitlab.com',
];

/** Reads a credential's value from the server's env var `name` on every start and resume. */
export function env(name: string): EnvironmentEnvSource {
  if (typeof name !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
    throw new Error(`[plugin-environments] env() needs an env var name, not '${String(name)}'.`);
  }

  return { env: name };
}

const KEYS = [
  'name',
  'image',
  'size',
  'env',
  'workdir',
  'credentials',
  'network',
  'scripts',
  'repo',
  'repositories',
];

const REPO_WORKDIR = '/workspace';

const RESERVED = [
  /^LD_/,
  /^DYLD_/,
  /^GIT_/,
  /^(HTTPS?|FTP|ALL|NO)_PROXY$/i,
  /^(SSL_CERT_(FILE|DIR)|CURL_CA_BUNDLE|REQUESTS_CA_BUNDLE|NODE_EXTRA_CA_CERTS|GIT_SSL_CAINFO)$/,
];

function fail(name: string, message: string): never {
  throw new Error(`[plugin-environments] Environment '${name}' ${message}`);
}

function isEnvSource(from: EnvironmentCredentialSource): from is EnvironmentEnvSource {
  return typeof (from as Partial<EnvironmentEnvSource>).env === 'string';
}

function checkSource(name: string, key: string, from: unknown): void {
  const source = from as Record<string, unknown> | null;

  if (typeof source !== 'object' || source === null) {
    fail(
      name,
      `credential '${key}' needs \`from\`: a piece, { piece, as }, env('NAME') or { resolve }.`,
    );
  }

  if ('resolve' in source) {
    if (typeof source.resolve !== 'function' || Object.keys(source).some((k) => k !== 'resolve')) {
      fail(name, `credential '${key}' needs a single resolve function.`);
    }

    return;
  }

  if (isEnvSource(source as EnvironmentCredentialSource)) return;

  const piece = 'as' in source ? source.piece : source;

  if (typeof (piece as { piece?: unknown } | null)?.piece !== 'string') {
    fail(
      name,
      `credential '${key}' needs \`from\`: a piece, { piece, as }, env('NAME') or { resolve }.`,
    );
  }

  if ('as' in source && (typeof source.as !== 'string' || !source.as)) {
    fail(name, `credential '${key}' needs \`as\` to name an app account.`);
  }
}

function checkCredential(name: string, key: string, credential: EnvironmentCredential): void {
  if (typeof credential !== 'object' || credential === null) {
    fail(name, `credential '${key}' must be { from, hosts, inVm? }.`);
  }

  const unknown = Object.keys(credential).find((each) => !['from', 'hosts', 'inVm'].includes(each));

  if (unknown) fail(name, `credential '${key}' has no option '${unknown}'.`);

  checkSource(name, key, credential.from);
}

function checkKey(name: string, key: string, where: string): void {
  if (key === GIT_CREDENTIAL || key.startsWith(`${GIT_CREDENTIAL}_`)) {
    fail(name, `can't use '${key}' in \`${where}\`: the plugin sets it.`);
  }

  if (RESERVED.some((pattern) => pattern.test(key))) {
    fail(
      name,
      `can't set '${key}' in \`${where}\`: it changes how the VM's tools or network behave.`,
    );
  }
}

function covers(host: string, pattern: string): boolean {
  const plain = pattern.toLowerCase().replace(/:443$/, '');

  return plain === host || (plain.startsWith('*.') && host.endsWith(plain.slice(1)));
}

/** A host has one Git credential even when several repositories use it. */
export function repositoryPlan(environment: Environment) {
  if (environment.repo !== undefined && environment.repositories !== undefined) {
    throw new Error('Choose either repo or repositories.');
  }

  if (environment.repo && 'directory' in environment.repo) {
    throw new Error('Use repositories to select a directory. The repo option clones into workdir.');
  }

  const repositories = environment.repo
    ? [environment.repo]
    : resolveRepositories(environment.repositories === undefined ? [] : environment.repositories);

  const credentials = new Map<string, { key: string; source: string }>();

  for (const { url } of repositories) {
    const { host } = new URL(url);
    if (credentials.has(host)) continue;

    const matches = Object.entries(environment.credentials ?? {})
      .filter(([, { hosts }]) => hosts.some((pattern) => covers(host, pattern)))
      .map(([name]) => name);

    if (matches.length > 1) {
      throw new Error(
        `the credentials ${matches.map((each) => `'${each}'`).join(' and ')} both cover the repo's host. Keep one, so git knows which to send.`,
      );
    }

    if (matches.length) {
      const key = credentials.size ? `${GIT_CREDENTIAL}_${credentials.size + 1}` : GIT_CREDENTIAL;

      credentials.set(host, { key, source: matches[0] });
    }
  }

  return { repositories, credentials };
}

/** The machine an environment makes, with `network.agent` as its network. */
export function machineFor(environment: Environment): VMMachine {
  const credentials = Object.entries(environment.credentials ?? {}).map(
    ([key, { hosts, inVm }]) => [key, { hosts, ...(inVm === undefined ? {} : { inVm }) }] as const,
  );

  const plan = repositoryPlan(environment);

  for (const [host, { key, source }] of plan.credentials) {
    const { inVm } = environment.credentials![source];

    credentials.push([key, { hosts: [host], ...(inVm === undefined ? {} : { inVm }) }]);
  }

  const workdir = environment.workdir ?? (plan.repositories.length ? REPO_WORKDIR : undefined);

  return {
    ...(environment.image ? { image: environment.image } : {}),
    ...(environment.size ? { size: environment.size } : {}),
    ...(environment.env ? { env: environment.env } : {}),
    ...(workdir ? { workdir } : {}),
    network: agentNetwork(environment),
    ...(credentials.length ? { credentials: Object.fromEntries(credentials) } : {}),
  };
}

export function agentNetwork(environment: Environment): VMNetwork {
  return environment.network?.agent ?? [...trustedHosts];
}

export function setupNetwork(environment: Environment): VMNetwork {
  return environment.network?.setup ?? 'open';
}

/** Whether the environment has work to do on its first start, which runs under `network.setup`. */
export function hasSetup(environment: Environment): boolean {
  return Boolean(
    environment.repo || environment.repositories?.length || environment.scripts?.setup,
  );
}

/** Checks one definition before saving it, without reading credentials or provisioning a VM. */
export function validateEnvironment(environment: Environment): void {
  if (typeof environment?.name !== 'string' || !environment.name) {
    throw new Error('[plugin-environments] Every environment needs a `name`.');
  }

  const { name } = environment;

  const unknown = Object.keys(environment).find((key) => !KEYS.includes(key));

  if (unknown) fail(name, `has no option '${unknown}'. It takes ${KEYS.join(', ')}.`);

  for (const key of Object.keys(environment.env ?? {})) checkKey(name, key, 'env');

  for (const [key, credential] of Object.entries(environment.credentials ?? {})) {
    checkKey(name, key, 'credentials');
    checkCredential(name, key, credential);
  }

  const network = environment.network ?? {};
  const extra = Object.keys(network).find((key) => !['setup', 'agent'].includes(key));

  if (extra) fail(name, `\`network\` has no option '${extra}'. It takes setup, agent.`);

  const scripts = environment.scripts ?? {};
  const script = Object.entries(scripts).find(
    ([key, value]) => !['setup', 'start'].includes(key) || typeof value !== 'string' || !value,
  );

  if (script) {
    fail(name, `\`scripts.${script[0]}\` must be a command, and scripts take setup, start.`);
  }

  if (environment.repo !== undefined) {
    const { author, branch, url } = environment.repo;
    let parsed: URL | undefined;

    try {
      parsed = new URL(url);
    } catch {
      parsed = undefined;
    }

    if (parsed?.protocol !== 'https:' || parsed.username || parsed.password) {
      fail(name, '`repo.url` must be an https URL with no user or password in it.');
    }

    if (branch !== undefined && (typeof branch !== 'string' || !/^[\w./-]+$/.test(branch))) {
      fail(name, '`repo.branch` must be a branch name.');
    }

    if (
      author !== undefined &&
      ![author?.name, author?.email].every((value) => typeof value === 'string' && value.trim())
    ) {
      fail(name, '`repo.author` must be { name, email }.');
    }
  }

  try {
    const machine = machineOf(machineFor(environment));
    const setup = setupNetwork(environment);

    machineOf({ network: setup });

    if (environment.repositories?.length && setup !== 'open') {
      if (setup === 'none') {
        throw new Error('Cloning repositories requires network access during setup.');
      }

      const { network } = specOf({ ...machine, network: setup });

      for (const [index, { url }] of environment.repositories.entries()) {
        const { host } = new URL(url);

        if (
          !Array.isArray(network) ||
          !network.some((rule) => covers(host, typeof rule === 'string' ? rule : rule.host))
        ) {
          throw new Error(
            `Repository ${index + 1} needs access to ${host}. Allow this host during setup.`,
          );
        }
      }
    }
  } catch (error) {
    fail(name, `is invalid: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** Checks the environments and the agents that name one, so a mistake fails at startup. */
export function checkEnvironments(
  environments: Environment[],
  agents: AgentConfig[] = [],
): Map<string, Environment> {
  if (!Array.isArray(environments)) {
    throw new Error('[plugin-environments] `environments` must be a list.');
  }

  const byName = new Map<string, Environment>();

  for (const environment of environments) {
    validateEnvironment(environment);

    if (byName.has(environment.name)) {
      throw new Error(`[plugin-environments] Two environments are named '${environment.name}'.`);
    }

    byName.set(environment.name, environment);
  }

  for (const agent of agents) {
    if (typeof agent.environment === 'string' && !byName.has(agent.environment)) {
      throw new Error(
        `[plugin-environments] Agent '${agent.slug}' names the environment '${agent.environment}', which isn't defined. Defined: ${[...byName.keys()].join(', ') || 'none'}.`,
      );
    }
  }

  return byName;
}
