import type { DeployTarget } from 'frogbot';

import { deployUsage } from './cli/flags.js';

/** `frogbot deploy`'s default target: the app's code, keys and first data, built and hosted by Dojo. */
export const dojoTarget: DeployTarget = {
  describe: "Host the app on Dojo, FrogBot's hosting (the default)",
  usage: deployUsage,
  preflight: async (context) => (await import('./cli/run.js')).preflightDojo(context),
  run: async (context) => (await import('./cli/run.js')).deployToDojo(context),
};
