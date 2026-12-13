import { randomInt } from 'node:crypto';

import { frogbotError } from 'frogbot';
import type { VMAccess, VMAdapter, VMBinding, VMLabels, VMState } from 'frogbot/vm';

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

/** A credential the machine may use, as smolvm's create body declares it. `start` sends its value by `name`. */
export type SmolvmCredentialBinding = {
  name: string;
  /** The guest environment variable that receives the placeholder. */
  environment_variable?: string;
  /** Hosts the value may be sent to: lowercase DNS names, or `*.example.com`. */
  allowed_hosts: string[];
  methods?: string[];
  /** Sets this request header to the value on every request to an allowed host. */
  set_header?: string;
};

/** Fields of smolvm's create body. FrogBot sets `name` and `labels`. */
export type SmolvmMachine = {
  image?: string;
  cpus?: number;
  memoryMb?: number;
  storageGb?: number;
  env?: Record<string, string>;
  workdir?: string;
  /** Outbound access: `false` (smolvm's default), `true`, or the hosts and CIDRs the machine may reach. */
  network?:
    | boolean
    | { mode: 'blocked' | 'open' }
    | { mode: 'allowCidrs'; cidrs?: string[]; hosts?: string[] };
  /** The credentials whose values `frogbot.vm.start` and `resume` send. */
  credentials?: { credentials: SmolvmCredentialBinding[] };
};

export type SmolvmAdapterOptions = {
  /** The smolvm server. `http://` is for one on this host; another host needs `https://` and `tls`. */
  url: string;
  /** Mutual TLS: the CA that signed the server's certificate, and this app's client certificate and key. */
  tls?: SmolvmTLS;
  access?: VMAccess;
  /** What every machine is created with, such as `{ image: 'node:22', memoryMb: 2048 }`. */
  machine?: SmolvmMachine;
};

/** What `smolvmAdapter` stores for a VM: the server it is on and its machine name. */
export type SmolvmBinding = { url: string; machine: string };

type MachineInfo = {
  name: string;
  state: string;
  labels?: Record<string, string>;
  stateReason?: string;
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

const PORT_RANGE = [20_000, 30_000] as const;

/** The machine name for a VM id: smolvm takes letters, digits, `_` and single hyphens. */
export function machineName(vmId: string): string {
  const safe = vmId
    .replace(/[^A-Za-z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/-$/, '');

  return `frogbot-${safe}`.slice(0, 128);
}

function bindingOf(binding: VMBinding): SmolvmBinding {
  if (typeof binding.url !== 'string' || typeof binding.machine !== 'string') {
    throw new Error(`[vm-smolvm] not a smolvm binding: ${JSON.stringify(binding)}`);
  }

  return { url: binding.url, machine: binding.machine };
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
  const { access, machine: extra = {}, ...connection } = options;

  checkConnection(connection, { mutualTLS: true });

  const ports = isLoopback(connection.url);
  const servers = new Map<string, SmolvmHttp>([[connection.url, smolvmHttp(connection)]]);

  function server(url: string): SmolvmHttp {
    let http = servers.get(url);

    if (!http) {
      http = smolvmHttp({ ...connection, url });
      servers.set(url, http);
    }

    return http;
  }

  const home = server(connection.url);
  const path = (name: string) => `/machines/${encodeURIComponent(name)}`;

  async function info(http: SmolvmHttp, name: string, signal?: AbortSignal) {
    try {
      return await http.json<MachineInfo>({
        method: 'GET',
        path: path(name),
        ...(signal ? { signal } : {}),
      });
    } catch (error) {
      if (isSmolvmError(error, 404)) return null;

      throw error;
    }
  }

  async function lookup({ labels, signal }: { labels: VMLabels; signal?: AbortSignal }) {
    const { machines } = await home.json<{ machines: MachineInfo[] }>({
      method: 'GET',
      path: '/machines',
      ...(signal ? { signal } : {}),
    });

    const found = machines.find((candidate) => matches(candidate, labels));

    return found ? { binding: { url: home.url, machine: found.name } } : null;
  }

  async function lifecycle(binding: VMBinding, action: string, json?: unknown) {
    const { machine, url } = bindingOf(binding);

    await server(url).json({
      method: 'POST',
      path: `${path(machine)}/${action}`,
      json: json ?? {},
    });
  }

  async function sendCredentials(binding: VMBinding, values: Record<string, string>) {
    const { machine, url } = bindingOf(binding);

    await server(url).json({
      method: 'PUT',
      path: `${path(machine)}/credential-values`,
      json: { values },
    });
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

  return {
    name: 'smolvm',
    capabilities: { pause: 'memory', branch: true, pty: true, ports, watch: false },
    ...(access ? { access } : {}),
    async create({ labels, signal, vmId }) {
      const name = machineName(vmId);

      try {
        await home.json({
          method: 'POST',
          path: '/machines',
          json: { ...extra, name, labels },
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
    async start({ binding, branchable, credentials }) {
      await sendCredentials(binding, credentials);
      await lifecycle(binding, 'start', { branchable: branchable ?? false });
    },
    stop: ({ binding }) => lifecycle(binding, 'stop'),
    async destroy({ binding }) {
      if (!binding) return;

      const { machine, url } = bindingOf(binding);

      try {
        await server(url).json({ method: 'DELETE', path: path(machine) });
      } catch (error) {
        if (!isSmolvmError(error, 404)) throw error;
      }
    },
    pause: ({ binding }) => lifecycle(binding, 'pause'),
    async resume({ binding, credentials }) {
      await sendCredentials(binding, credentials);
      await lifecycle(binding, 'resume');
    },
    async branch({ labels, signal, source, vmId }) {
      const { machine, url } = bindingOf(source.binding);
      const name = machineName(vmId);

      await server(url).json({
        method: 'POST',
        path: `${path(machine)}/branches`,
        json: { name, labels },
        ...(signal ? { signal } : {}),
      });

      return { binding: { url, machine: name } };
    },
    connect: ({ binding }) =>
      Promise.resolve().then(() => {
        const target = bindingOf(binding);

        const client = machineClient(server(target.url), target.machine);

        if (!ports || !isLoopback(target.url)) return smolvmDriver(client);

        return smolvmDriver(client, {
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
