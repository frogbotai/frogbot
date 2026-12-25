import { appSlug } from './app.js';
import { DeployError } from './error.js';
import { checkLocalDatabase, checkLocalUploads, hasScheduledJobs } from './preflight.js';
import type { DeployContext, PreflightIssue } from './types.js';

/** The flags every cloud target takes, for its `parseTargetArgs`. */
export const cloudOptions = {
  region: { type: 'string' },
  service: { type: 'string' },
  'min-instances': { type: 'string' },
} as const;

export type CloudFlags = {
  region?: string;
  /** `--service`, or the app's `package.json` name. */
  service: string;
  /** 1 unless `--min-instances 0`: always on, so scheduled jobs run on time. */
  minInstances: 0 | 1;
};

/** The usage of every cloud target's flags, then `usage`, the target's own. */
export const cloudUsage = (usage: string): string =>
  `[--region <region>] [--service <name>] [--min-instances 0|1] ${usage}`;

/** Checks the flags every cloud target takes and fills in their defaults. */
export function cloudFlags(
  context: DeployContext,
  {
    region,
    service = appSlug(context.root),
    'min-instances': minInstances = '1',
  }: { region?: string; service?: string; 'min-instances'?: string },
): CloudFlags {
  if (minInstances !== '0' && minInstances !== '1') {
    throw new DeployError(
      `--min-instances is 0 or 1: a cloud deploy runs one copy at most (got ${minInstances}).`,
      2,
    );
  }

  if (!/^[a-z][a-z0-9-]{0,48}$/.test(service)) {
    throw new DeployError(
      `--service ${service}: use lowercase letters, digits and dashes, starting with a letter.`,
      2,
    );
  }

  return { region, service, minInstances: minInstances === '0' ? 0 : 1 };
}

/** `LOCAL_DATABASE` and `LOCAL_UPLOADS`: data a cloud container would lose on restart. */
export function cloudIssues(context: DeployContext, storagePackage: string): PreflightIssue[] {
  return [checkLocalDatabase(context), checkLocalUploads(context.config, storagePackage)].filter(
    (issue): issue is PreflightIssue => issue !== undefined,
  );
}

/** Warns that scheduled jobs wait for a request when the app may scale to zero. */
export function warnIdleJobs(context: DeployContext, minInstances: 0 | 1): void {
  if (minInstances === 0 && hasScheduledJobs(context.config)) {
    context.log(
      '[frogbot] --min-instances 0: the app stops when idle, so its scheduled jobs wait until a request wakes it.',
    );
  }
}
