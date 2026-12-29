import { randomInt } from 'node:crypto';

import { frogbotError, isFrogBotError } from 'frogbot';
import {
  requireCredentialPorts,
  requireEnforceable,
  type VMAccess,
  type VMAdapter,
  type VMBinding,
  type VMCapabilities,
  type VMLabels,
  type VMMachineSpec,
  type VMNetwork,
  type VMRef,
  type VMState,
} from 'frogbot/vm';

import { whenFree } from './busy.js';
import { machineClient } from './client.js';
import { smolvmDriver } from './driver.js';
import {
  checkConnection,
  isLoopback,
  isSmolvmError,
  type SmolvmHttp,
  smolvmHttp,
  type SmolvmTLS,
} from './http.js';

export type SmolvmAdapterOptions = {
  /**
   * The smolvm server. `http://` is for one on this host; another host needs `https://` and `tls`, or a user name and
   * password in the URL for a proxy in front of it. FrogBot never stores or prints the password.
   */
  url: string;
  /** Mutual TLS: the CA that signed the server's certificate, and this app's client certificate and key. */
  tls?: SmolvmTLS;
  access?: VMAccess;
};

/** What `smolvmAdapter` stores for a VM: the server it is on and its machine name. */
export type SmolvmBinding = { url: string; machine: string };

type MachineInfo = {
  name: string;
  state: string;
  labels?: Record<string, string>;
  stateReason?: string;
  network?: boolean;
  allowedHosts?: string[] | null;
  allowedCidrs?: string[] | null;
  egressRules?: unknown[];
  ports?: { host: number; guest: number; protocol?: string }[];
};

const STATES: Record<string, VMState> = {
  created: 'stopped',
  stopped: 'stopped',
  running: 'running',
  paused: 'paused',
  pausing: 'paused',
  frozen: 'paused',
  failed: 'failed',
  unreachable: 'failed',
};

const PAUSE_LOST = /paused RAM image is lost/;

const PORT_RANGE = [20_000, 30_000] as const;

/** The machine name for a VM id: smolvm takes letters, digits, `_` and single hyphens. */
export function machineName(vmId: string): string {
  const safe = vmId
    .replace(/[^A-Za-z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/-$/, '');

  return `frogbot-${safe}`.slice(0, 128);
}

function isMachine(answer: Partial<MachineInfo> | null | undefined): answer is MachineInfo {
  return typeof answer?.name === 'string' && typeof answer.state === 'string';
}

function notSmolvm({ url }: SmolvmHttp) {
  const cause = new Error(`${url} answered, but not as smolvm does.`);

  return frogbotError('vm.unreachable', { cause });
}

function bindingOf(binding: VMBinding): SmolvmBinding {
  if (typeof binding.url !== 'string' || typeof binding.machine !== 'string') {
    throw new Error(`[vm-smolvm] not a smolvm binding: ${JSON.stringify(binding)}`);
  }

  return { url: binding.url, machine: binding.machine };
}

function networkOf(network: VMNetwork) {
  if (network === 'open') return { mode: 'open' };
  if (network === 'none' || network.length === 0) return { mode: 'blocked' };

  const hosts = network.map((rule) => (typeof rule === 'string' ? rule : rule.host));

  return {
    mode: 'allowCidrs',
    hosts: [...new Set(hosts.map((host) => host.replace(/^\*\./, '').replace(/:443$/, '')))],
  };
}

function matchesNetwork(machine: MachineInfo, network: VMNetwork): boolean {
  const policy = networkOf(network);

  if (policy.mode === 'blocked') return machine.network === false;
  if (!machine.network || machine.allowedCidrs != null || machine.egressRules?.length) return false;
  if (!policy.hosts) return !machine.allowedHosts?.length;

  const hosts = new Set(machine.allowedHosts);

  return hosts.size === policy.hosts.length && policy.hosts.every((host) => hosts.has(host));
}

function createBody({ credentials, env, image, network, size, workdir }: VMMachineSpec) {
  const bindings = Object.entries(credentials ?? {}).map(([name, { hosts }]) => ({
    name,
    environment_variable: name,
    allowed_hosts: hosts.map((host) => host.replace(/:443$/, '')),
  }));

  return {
    network: networkOf(network),
    ...(image ? { image } : {}),
    ...(size?.cpus ? { cpus: size.cpus } : {}),
    ...(size?.memoryMb ? { memoryMb: size.memoryMb } : {}),
    ...(size?.diskGb ? { storageGb: size.diskGb } : {}),
    ...(env ? { env } : {}),
    ...(workdir ? { workdir } : {}),
    ...(bindings.length > 0 ? { credentials: { credentials: bindings } } : {}),
  };
}

function capabilitiesOf(ports: boolean): VMCapabilities {
  return {
    pause: 'memory',
    branch: true,
    pty: true,
    ports,
    watch: false,
    credentials: 'host',
    network: { methods: false, paths: false, gitPushRefs: false, credentialPorts: [443] },
  };
}

function matches(info: MachineInfo, labels: VMLabels): boolean {
  return Object.entries(labels).every(([key, value]) => info.labels?.[key] === value);
}

/**
 * A VM adapter for one smolvm server (`smolvm serve`). Over another host it needs `https://` and mutual TLS:
 * `tls: { ca, cert, key }`. smolvm publishes a machine's ports on its own loopback, so `endpoint` (the `ports`
 * capability) works only with a server on this host.
 */
export function smolvmAdapter(options: SmolvmAdapterOptions): VMAdapter {
  const { access, ...connection } = options;

  checkConnection(connection, { mutualTLS: true });

  const ports = isLoopback(connection.url);
  const home = smolvmHttp(connection);
  const servers = new Map<string, SmolvmHttp>([[home.url, home]]);

  function server(url: string): SmolvmHttp {
    let http = servers.get(url);

    if (!http) {
      http = smolvmHttp({ ...connection, url });
      servers.set(url, http);
    }

    return http;
  }

  const path = (name: string) => `/machines/${encodeURIComponent(name)}`;

  async function info(http: SmolvmHttp, name: string, signal?: AbortSignal) {
    try {
      const machine = await http.json<Partial<MachineInfo> | null | undefined>({
        method: 'GET',
        path: path(name),
        quick: true,
        ...(signal ? { signal } : {}),
      });

      if (!isMachine(machine)) throw notSmolvm(http);

      return machine;
    } catch (error) {
      if (isSmolvmError(error, 404)) return null;

      throw error;
    }
  }

  async function lookup({ labels, signal }: { labels: VMLabels; signal?: AbortSignal }) {
    const answer = await home.json<{ machines?: MachineInfo[] } | null | undefined>({
      method: 'GET',
      path: '/machines',
      quick: true,
      ...(signal ? { signal } : {}),
    });

    if (!Array.isArray(answer?.machines)) throw notSmolvm(home);

    const found = answer.machines.find((candidate) => matches(candidate, labels));

    return found ? { binding: { url: home.url, machine: found.name } } : null;
  }

  async function onMachine(
    binding: VMBinding,
    request: { method: 'POST' | 'PUT'; action: string; json: unknown; signal?: AbortSignal },
  ): Promise<void> {
    const { machine, url } = bindingOf(binding);
    const { action, json, method, signal } = request;
    const http = server(url);

    try {
      await whenFree(
        () =>
          http.json({
            method,
            path: `${path(machine)}/${action}`,
            json,
            ...(signal ? { signal } : {}),
          }),
        signal,
      );
    } catch (error) {
      if (isSmolvmError(error, 404)) {
        throw frogbotError('vm.not-found', `The machine '${machine}' is gone.`);
      }

      if (!isSmolvmError(error, 409)) throw error;

      const state = STATES[(await info(http, machine))?.state ?? ''];

      if (action === 'network' && (state === 'running' || state === 'paused')) {
        throw frogbotError('vm.running', `Stop the machine '${machine}' to change its network.`);
      }

      if (state === 'stopped' || (state === 'paused' && action !== 'resume')) {
        throw frogbotError('vm.not-running', `The machine '${machine}' isn't running.`);
      }

      throw error;
    }
  }

  type Target = Pick<VMRef, 'binding' | 'signal'>;

  const setNetwork = ({ binding, signal }: Target, network: VMNetwork) =>
    onMachine(binding, {
      method: 'PUT',
      action: 'network',
      json: networkOf(network),
      ...(signal ? { signal } : {}),
    });

  const lifecycle = ({ binding, signal }: Target, action: string, json: unknown = {}) =>
    onMachine(binding, { method: 'POST', action, json, ...(signal ? { signal } : {}) });

  const sendCredentials = ({ binding, signal }: Target, values: Record<string, string>) =>
    onMachine(binding, {
      method: 'PUT',
      action: 'credential-values',
      json: { values },
      ...(signal ? { signal } : {}),
    });

  const refused = (error: unknown) =>
    isFrogBotError(error, 'vm.not-running') || isSmolvmError(error, 409);

  const resume = (target: Target) =>
    lifecycle(target, 'resume').catch(async (cause: unknown) => {
      if (!isSmolvmError(cause) || !PAUSE_LOST.test(cause.message)) throw cause;

      await lifecycle(target, 'stop');

      throw frogbotError('vm.not-running', {
        detail:
          "The machine's memory was lost while it was paused. It is stopped now, with its files.",
        cause,
      });
    });

  async function bringTo(
    wanted: 'running' | 'stopped',
    target: Target,
    request: () => Promise<void>,
  ): Promise<void> {
    const { machine, url } = bindingOf(target.binding);

    for (let attempt = 1; ; attempt += 1) {
      try {
        return await request();
      } catch (cause) {
        if (!refused(cause) || attempt === 3) throw cause;

        const now = STATES[(await info(server(url), machine, target.signal))?.state ?? ''];

        if (now === wanted) return;
        if (now !== 'paused') continue;

        const resumed = await resume(target).then(
          () => true,
          (error: unknown) => {
            if (refused(error)) return false;

            throw error;
          },
        );

        if (resumed && wanted === 'running') return;
      }
    }
  }

  const publishing = new Map<string, Promise<unknown>>();

  async function endpoint(binding: SmolvmBinding, port: number, protocol: 'http' | 'ws') {
    const http = server(binding.url);
    const url = (published: number) => ({ url: `${protocol}://127.0.0.1:${published}` });

    for (let attempt = 0; attempt < 10; attempt += 1) {
      const current = await info(http, binding.machine);

      if (!current) throw frogbotError('vm.not-found', `The machine '${binding.machine}' is gone.`);

      const ports = current.ports ?? [];
      const published = ports.find(
        (mapping) => mapping.guest === port && (mapping.protocol ?? 'tcp') === 'tcp',
      );

      if (published) return url(published.host);

      const hostPort = randomInt(...PORT_RANGE);

      try {
        await http.json({
          method: 'PUT',
          path: `${path(binding.machine)}/ports`,
          json: { ports: [...ports, { host: hostPort, guest: port }] },
        });

        return url(hostPort);
      } catch (error) {
        if (!(isSmolvmError(error, 409) && error.code === 'PORT_IN_USE')) throw error;
      }
    }

    throw new Error(`[vm-smolvm] found no free host port for guest port ${port}`);
  }

  const adapter = { name: 'smolvm', capabilities: capabilitiesOf(ports) };

  return {
    ...adapter,
    ...(access ? { access } : {}),
    async create({ labels, machine, signal, vmId }) {
      requireCredentialPorts(adapter, machine);
      requireEnforceable(adapter, machine.network);

      const name = machineName(vmId);
      const body = createBody(machine);

      try {
        await home.json({
          method: 'POST',
          path: '/machines',
          json: { ...body, name, labels },
          ...(signal ? { signal } : {}),
        });
      } catch (error) {
        if (!isSmolvmError(error, 409)) throw error;

        const existing = await info(home, name, signal);

        if (!existing || !matches(existing, labels)) {
          throw new Error(`[vm-smolvm] a machine named '${name}' exists and isn't VM '${vmId}'`);
        }
      }

      return { binding: { url: home.url, machine: name } };
    },
    lookup: ({ labels, signal }) => lookup({ labels, ...(signal ? { signal } : {}) }),
    async inspect({ binding, signal }) {
      const { machine, url } = bindingOf(binding);
      const current = await info(server(url), machine, signal);

      if (!current) return { state: 'lost', reason: `smolvm has no machine '${machine}'` };

      const state = STATES[current.state] ?? 'failed';
      const reason =
        current.stateReason ?? (state === 'failed' ? `smolvm state '${current.state}'` : undefined);

      return { state, ...(reason ? { reason } : {}) };
    },
    async start({ binding, branchable, credentials, machine: saved, network, signal }) {
      const target = { binding, ...(signal ? { signal } : {}) };
      const savedNetwork = saved?.network;

      if (saved) {
        requireCredentialPorts(adapter, saved);
        requireEnforceable(adapter, saved.network);
      }

      const restoreNetwork = async () => {
        if (network === undefined || savedNetwork === undefined) return;

        const { machine, url } = bindingOf(binding);
        const current = await info(server(url), machine).catch(() => undefined);

        if (current && matchesNetwork(current, savedNetwork)) return;

        await setNetwork({ binding }, savedNetwork)
          .catch(async () => {
            await bringTo('stopped', { binding }, () => lifecycle({ binding }, 'stop'));
            await setNetwork({ binding }, savedNetwork);
          })
          .catch(() => undefined);
      };

      if (network !== undefined) {
        requireEnforceable(adapter, network);

        await setNetwork(target, network).catch(async (error: unknown) => {
          if (isFrogBotError(error, 'vm.unreachable') || signal?.aborted) await restoreNetwork();

          throw error;
        });
      } else if (savedNetwork !== undefined) {
        const { machine, url } = bindingOf(binding);
        const current = await info(server(url), machine, signal);

        if (!current) throw frogbotError('vm.not-found', `The machine '${machine}' is gone.`);
        if (!matchesNetwork(current, savedNetwork)) await setNetwork(target, savedNetwork);
      }

      try {
        if (
          !saved ||
          Object.keys(saved.credentials ?? {}).length ||
          Object.keys(credentials).length
        ) {
          await sendCredentials(target, credentials);
        }

        await bringTo('running', target, () =>
          lifecycle(target, 'start', { branchable: branchable ?? false }),
        );
      } catch (error) {
        await restoreNetwork();

        throw error;
      }
    },
    stop: (ref) => bringTo('stopped', ref, () => lifecycle(ref, 'stop')),
    async destroy({ binding, signal }) {
      if (!binding) return;

      const { machine, url } = bindingOf(binding);

      try {
        await whenFree(() => server(url).json({ method: 'DELETE', path: path(machine) }), signal);
      } catch (error) {
        if (!isSmolvmError(error, 404)) throw error;
      }
    },
    pause: (ref) => lifecycle(ref, 'pause'),
    async resume({ credentials, ...ref }) {
      await sendCredentials(ref, credentials);
      await resume(ref);
    },
    async branch({ labels, signal, source, vmId }) {
      const name = machineName(vmId);

      await onMachine(source.binding, {
        method: 'POST',
        action: 'branches',
        json: { name, labels },
        ...(signal ? { signal } : {}),
      });

      return { binding: { ...bindingOf(source.binding), machine: name } };
    },
    connect: ({ binding, workdir }) =>
      Promise.resolve().then(() => {
        const target = bindingOf(binding);

        const client = machineClient(server(target.url), target.machine);

        const options = workdir ? { cwd: workdir } : {};

        if (!ports || !isLoopback(target.url)) return smolvmDriver(client, options);

        return smolvmDriver(client, {
          ...options,
          endpoint: ({ port, protocol }) => {
            const key = `${target.url} ${target.machine}`;
            const next = (publishing.get(key) ?? Promise.resolve())
              .catch(() => undefined)
              .then(() => endpoint(target, port, protocol));

            publishing.set(key, next);

            return next;
          },
        });
      }),
  };
}
