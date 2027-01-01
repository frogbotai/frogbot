import { definePlugin } from 'frogbot';

import { environmentsAdapter } from './adapter.js';
import { checkEnvironments } from './config.js';
import { savedCollection, savedEndpoints } from './saved/store.js';
import { resolveWorkspace } from './saved/workspace.js';
import { setupsCollection } from './setups.js';
import type { EnvironmentsPluginOptions } from './types.js';

export { env, trustedHosts } from './config.js';
export { resolveRepositories } from './repositories.js';
export { getSavedEnvironment, listSavedEnvironments } from './saved/store.js';
export type { SavedEnvironment, SavedEnvironmentInput, WorkspaceSelection } from './saved/types.js';
export { workspaceEnvironment, workspaceField } from './saved/workspace.js';
export type {
  Environment,
  EnvironmentCredential,
  EnvironmentCredentialSource,
  EnvironmentEnvSource,
  EnvironmentsPluginOptions,
  Repository,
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
    const environments = checkEnvironments(options?.environments ?? [], config.agents);

    if (!config.vm) {
      throw new Error(
        '[plugin-environments] Set `vm` to a VM adapter, such as `smolvmAdapter({ url })`, to use environments.',
      );
    }

    if (
      options?.saved &&
      [...environments.keys()].some(
        (name) => name.startsWith('saved:') || name.startsWith('workspace:'),
      )
    ) {
      throw new Error(
        '[plugin-environments] The saved: and workspace: prefixes are reserved for saved environments.',
      );
    }

    return {
      ...config,
      collections: [
        ...(config.collections ?? []),
        setupsCollection(),
        ...(options?.saved ? [savedCollection(options.savedOverrides)] : []),
      ],
      ...(options?.saved ? { endpoints: [...(config.endpoints || []), ...savedEndpoints] } : {}),
      vm: environmentsAdapter({
        adapter: config.vm,
        environments,
        resolve: options?.saved ? resolveWorkspace : undefined,
      }),
    };
  },
});
