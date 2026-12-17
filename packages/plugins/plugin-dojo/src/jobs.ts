import { createHash, timingSafeEqual } from 'node:crypto';

import type { FrogBotConfig, FrogBotRequest } from 'frogbot';

import type { DojoEnv } from './env.js';

type RunAccess = (args: { req: FrogBotRequest }) => boolean | Promise<boolean>;

const digest = (value: string) => createHash('sha256').update(value).digest();

function defaultRunAccess(config: FrogBotConfig): RunAccess {
  return ({ req: { frogbot, user } }) => {
    const adminUser =
      config.admin?.user ??
      frogbot.config.collections.find((collection) => collection.auth)?.slug ??
      'users';

    return Boolean(user) && user!.collection === adminUser;
  };
}

/**
 * Lets Dojo run due jobs with `Authorization: Bearer <DOJO_JOBS_SECRET>`. Everyone else gets the
 * app's `jobs.access.run`, or Payload's default rule, copied because Payload doesn't export it
 * (`payload/src/auth/defaultAccess.ts`).
 */
export function withDojoJobs(config: FrogBotConfig, env: DojoEnv): FrogBotConfig {
  const run: RunAccess = config.jobs?.access?.run ?? defaultRunAccess(config);
  const expected = digest(`Bearer ${env.jobsSecret}`);

  return {
    ...config,
    jobs: {
      ...config.jobs,
      access: {
        ...config.jobs?.access,
        run: (args) => {
          const header = args.req.headers.get('authorization');

          if (header !== null && timingSafeEqual(digest(header), expected)) return true;

          return run(args);
        },
      },
    },
  };
}
