import type { SavedEnvironment, SavedEnvironmentInput } from '../saved/types.js';

export type Library = { environments: SavedEnvironment[]; trustedHosts: string[] };

export async function request<T>(path: string, data?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch(path, {
    method: data ? 'POST' : 'GET',
    cache: 'no-store',
    credentials: 'same-origin',
    signal,
    ...(data
      ? {
          body: JSON.stringify(data),
          headers: { 'Content-Type': 'application/json' },
        }
      : {}),
  });

  const body = await response.json().catch(() => null);
  if (!response.ok || !body) {
    throw new Error(
      body?.detail ??
        body?.errors?.[0]?.message ??
        body?.message ??
        (response.ok
          ? 'The server returned an unreadable response. Try again.'
          : 'The request failed (HTTP ' + response.status + '). Try again.'),
    );
  }

  return body as T;
}

export function createBlank(): SavedEnvironmentInput {
  return {
    name: '',
    source: 'blank',
    repo: '',
    branch: '',
    image: 'node:22',
    cpus: 1,
    memoryMb: 1024,
    diskGb: 10,
    network: 'limited',
    setupNetwork: 'open',
    hosts: [],
    secrets: [],
    setup: '',
    start: '',
    env: {},
  };
}

export function networkSummary({
  network,
  setupNetwork,
  hosts,
  setupHosts,
}: SavedEnvironmentInput) {
  const setup = setupNetwork === 'custom' ? count(setupHosts?.length ?? 0, 'host') : setupNetwork;
  const agent = network === 'custom' ? count(hosts.length, 'host') : network;

  return `Setup ${setup} · Agent ${agent}`;
}

export const count = (n: number, unit: string) => n + ' ' + unit + (n === 1 ? '' : 's');

export function repoLabel(item: SavedEnvironmentInput) {
  if (item.source === 'blank') return 'Empty workspace';

  const url = URL.parse(item.repo);

  return url && url.protocol === 'https:'
    ? (url.host + url.pathname).replace(/\.git$/, '')
    : 'Choose a repository';
}
