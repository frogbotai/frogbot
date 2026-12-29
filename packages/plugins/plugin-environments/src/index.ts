import { definePlugin } from 'frogbot';

import { environmentsAdapter } from './adapter.js';
import { checkEnvironments } from './config.js';
import { setupsCollection } from './setups.js';
import type { EnvironmentsPluginOptions } from './types.js';

export { env, trustedHosts } from './config.js';
export type {
  Environment,
  EnvironmentCredential,
  EnvironmentCredentialSource,
  EnvironmentEnvSource,
  EnvironmentsPluginOptions,
} from './types.js';

declare module 'frogbot' {
  interface RegisteredPlugins {
    'plugin-environments': EnvironmentsPluginOptions;
  }
}

/**
 * Defines the machines VMs start from: `frogbot.vm.create({ environment: 'node-web' })`, or an agent's
 * `environment`. It wraps the app's `vm` adapter, so it runs after the plugins that set one.
 */
export const environmentsPlugin = definePlugin<EnvironmentsPluginOptions>({
  slug: 'plugin-environments',
  order: 100,
  plugin: ({ config, options }) => {
    const environments = checkEnvironments(options?.environments, config.agents);

    if (!config.vm) {
      throw new Error(
        '[plugin-environments] Set `vm` to a VM adapter, such as `smolvmAdapter({ url })`, to use environments.',
      );
    }

    return {
      ...config,
      collections: [...(config.collections ?? []), setupsCollection()],
      vm: environmentsAdapter({ adapter: config.vm, environments }),
    };
  },
});
