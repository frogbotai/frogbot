import type { FrogBotRequest } from 'frogbot';

import { trustedHosts } from '../config.js';
import type { Environment } from '../types.js';
import type { SavedEnvironment } from './types.js';

type OpenCredential = (req: FrogBotRequest, name: string) => Promise<string>;

/** Translate a saved version into the same definition the VM adapter runs for fixed environments. */
export function machine(environment: SavedEnvironment, open: OpenCredential): Environment {
  const { key, image, cpus, memoryMb, diskGb, source, repo, branch, env, network, hosts } =
    environment;

  const credentials = Object.fromEntries(
    environment.secrets.map(({ name, hosts: allowed }) => [
      name,
      {
        from: {
          resolve: ({ req }: { req: FrogBotRequest }) => open(req, name),
        },
        hosts: allowed,
      },
    ]),
  );

  return {
    name: key,
    image,
    size: { cpus, memoryMb, diskGb },
    workdir: '/workspace',
    ...(source === 'repo' ? { repo: { url: repo, ...(branch && { branch }) } } : {}),
    env,
    credentials,
    network: {
      setup:
        environment.setupNetwork === 'limited'
          ? [...trustedHosts]
          : environment.setupNetwork === 'custom'
            ? (environment.setupHosts ?? [])
            : environment.setupNetwork,
      agent: network === 'limited' ? [...trustedHosts] : network === 'custom' ? hosts : network,
    },
    scripts: {
      ...(environment.setup.trim() && { setup: environment.setup }),
      ...(environment.start.trim() && { start: environment.start }),
    },
  };
}
