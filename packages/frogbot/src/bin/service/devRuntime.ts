import { type AppRuntime, nextRuntime, startNext } from './runtime.js';

/** What `frogbot up --dev` runs: `next dev`, with no build of its own. */
export type DevRuntime = Omit<AppRuntime, 'build'>;

/**
 * Runs `next dev` behind the supervisor's proxy, so `src/` and `public/` edits hot reload. It uses
 * Next's own `.next`, never a build slot. `FROGBOT_SUPERVISED` tells `withFrogBot` that no one reads
 * the output, as for production builds, so Next's agent upgrade notice, which exits to be seen,
 * stays off.
 */
export const devRuntime: DevRuntime = {
  prepare: nextRuntime.prepare,

  start: (app, _slot, port) =>
    startNext({
      app,
      command: 'dev',
      port,
      env: {
        ...app.env,
        NODE_ENV: 'development',
        FROGBOT_SUPERVISED: '1',
        FROGBOT_DIST_DIR: undefined,
        FROGBOT_SERVICE: undefined,
      },
      tag: 'dev server',
    }),
};
