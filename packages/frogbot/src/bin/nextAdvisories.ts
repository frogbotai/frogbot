import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import semver from 'semver';

/** The `next` range `@frogbotai/next` accepts as a peer, so an app can take any version in it without a FrogBot release. */
export const NEXT_PEER_RANGE = '>=16.4.0 <17.0.0';

const REGISTRY = 'https://registry.npmjs.org';

/** One npm security advisory against a `next` version. */
export type NextAdvisory = {
  id: number;
  severity: string;
  title: string;
  url: string;
  vulnerableVersions: string;
};

/** What npm reports for an installed `next`, and the version that fixes it. */
export type NextAdvisoryReport = {
  advisories: NextAdvisory[];
  /** The lowest unaffected version inside the peer range, at or above `version`; `undefined` when only a FrogBot release can fix it. */
  fix: string | undefined;
  peerRange: string;
  version: string;
};

/** Options for {@link checkNextAdvisories}. */
export type NextAdvisoriesCheckProps = {
  fetch?: typeof globalThis.fetch;
  peerRange?: string;
  registry?: string;
  timeoutMs?: number;
  version: string;
};

/** Options for {@link findNextFix}. */
export type NextFixFindProps = {
  peerRange: string;
  /** Versions npm has published; the fix is one of these, or `version` itself. */
  published: string[];
  vulnerableRanges: string[];
  version: string;
};

const withCanaries = { includePrerelease: true };

/**
 * The lowest version at or above `version`, inside `peerRange`, that no vulnerable range covers. It is a
 * prerelease only when `version` is one. Throws on a range semver can't read.
 */
export function findNextFix({
  peerRange,
  published,
  version,
  vulnerableRanges,
}: NextFixFindProps): string | undefined {
  if (
    !semver.valid(version) ||
    ![peerRange, ...vulnerableRanges].every((range) => semver.validRange(range))
  ) {
    throw new Error(`can't read the ranges for next ${version}`);
  }

  const canary = semver.prerelease(version) !== null;

  const affected = (candidate: string) =>
    vulnerableRanges.some((range) => semver.satisfies(candidate, range, withCanaries));

  const inPeer = (candidate: string) =>
    [candidate, semver.coerce(candidate) ?? candidate].every((entry) =>
      semver.satisfies(entry, peerRange, withCanaries),
    );

  const later = published.filter(
    (candidate) =>
      semver.valid(candidate) &&
      semver.gt(candidate, version) &&
      (canary || !semver.prerelease(candidate)) &&
      inPeer(candidate),
  );

  return [version, ...semver.sort(later)].find((candidate) => !affected(candidate));
}

type BulkAdvisory = {
  id: number;
  severity: string;
  title: string;
  url: string;
  vulnerable_versions: string;
};

type RegistryProps = Required<Pick<NextAdvisoriesCheckProps, 'fetch' | 'registry' | 'timeoutMs'>>;

async function request(
  props: RegistryProps,
  path: string,
  init: RequestInit = {},
): Promise<Response | undefined> {
  try {
    return await props.fetch(`${props.registry}${path}`, {
      ...init,
      signal: AbortSignal.timeout(props.timeoutMs),
    });
  } catch {
    return undefined;
  }
}

async function queryAdvisories(
  props: RegistryProps,
  version: string,
): Promise<NextAdvisory[] | undefined> {
  const response = await request(props, '/-/npm/v1/security/advisories/bulk', {
    body: JSON.stringify({ next: [version] }),
    headers: { 'content-type': 'application/json' },
    method: 'POST',
  });

  if (!response?.ok) return undefined;

  const body = (await response.json().catch(() => undefined)) as
    undefined | { next?: BulkAdvisory[] };

  return (
    body?.next?.map((advisory) => ({
      id: advisory.id,
      severity: advisory.severity,
      title: advisory.title,
      url: advisory.url,
      vulnerableVersions: advisory.vulnerable_versions,
    })) ?? (body ? [] : undefined)
  );
}

async function publishedVersions(props: RegistryProps): Promise<string[] | undefined> {
  const response = await request(props, '/next', {
    headers: { accept: 'application/vnd.npm.install-v1+json; q=1.0, application/json; q=0.8' },
  });

  if (!response?.ok) return undefined;

  const body = (await response.json().catch(() => undefined)) as
    undefined | { versions?: Record<string, unknown> };

  return body?.versions ? Object.keys(body.versions) : undefined;
}

/**
 * Asks npm's bulk advisory endpoint about a `next` version and finds the version that fixes it.
 * Candidates are the versions npm has published, and each is checked against npm too, so an advisory that only covers newer versions still counts.
 * Returns `undefined` when the registry can't be reached or answers with an error, and throws when an advisory's range can't be read.
 */
export async function checkNextAdvisories({
  fetch = globalThis.fetch,
  peerRange = NEXT_PEER_RANGE,
  registry = REGISTRY,
  timeoutMs = 5000,
  version,
}: NextAdvisoriesCheckProps): Promise<NextAdvisoryReport | undefined> {
  const props = { fetch, registry, timeoutMs };

  const advisories = await queryAdvisories(props, version);

  if (!advisories) return undefined;
  if (advisories.length === 0) return { advisories, fix: version, peerRange, version };

  const published = await publishedVersions(props);

  if (!published) return undefined;

  const ranges = new Set(advisories.map((advisory) => advisory.vulnerableVersions));

  for (;;) {
    const fix = findNextFix({ peerRange, published, version, vulnerableRanges: [...ranges] });

    if (!fix) return { advisories, fix: undefined, peerRange, version };

    const fixAdvisories = await queryAdvisories(props, fix);

    if (!fixAdvisories) return undefined;
    if (fixAdvisories.length === 0) return { advisories, fix, peerRange, version };

    ranges.add(fix);

    for (const advisory of fixAdvisories) ranges.add(advisory.vulnerableVersions);
  }
}

const SEVERITIES = ['critical', 'high', 'moderate', 'low'];

const LOCKFILES: [file: string, command: string][] = [
  ['pnpm-lock.yaml', 'pnpm add'],
  ['package-lock.json', 'npm install'],
  ['yarn.lock', 'yarn add'],
  ['bun.lock', 'bun add'],
  ['bun.lockb', 'bun add'],
];

/**
 * The `next` version installed for the app in `dir`: the nearest `node_modules/next` in `dir` or a
 * folder above it, never one `NODE_PATH` adds. `undefined` when there is none.
 */
export function installedNextVersion(dir: string): string | undefined {
  for (let folder = dir; ; folder = dirname(folder)) {
    const file = join(folder, 'node_modules', 'next', 'package.json');

    if (existsSync(file)) {
      try {
        const { version } = JSON.parse(readFileSync(file, 'utf8')) as { version?: unknown };

        return typeof version === 'string' ? version : undefined;
      } catch {
        return undefined;
      }
    }

    if (dirname(folder) === folder) return undefined;
  }
}

/**
 * The command that installs `next@<version>` with the package manager whose lockfile is nearest to
 * `dir`, in it or a folder above it; pnpm when there is none.
 */
export function nextInstallCommand(dir: string, version: string): string {
  for (let folder = dir; ; folder = dirname(folder)) {
    const command = LOCKFILES.find(([file]) => existsSync(join(folder, file)))?.[1];

    if (command) return `${command} next@${version}`;
    if (dirname(folder) === folder) return `pnpm add next@${version}`;
  }
}

function severities(advisories: NextAdvisory[]): string {
  const counts = new Map<string, number>();

  for (const { severity } of advisories) counts.set(severity, (counts.get(severity) ?? 0) + 1);

  return [...counts]
    .sort(([a], [b]) => {
      const rank = (severity: string) =>
        SEVERITIES.includes(severity) ? SEVERITIES.indexOf(severity) : SEVERITIES.length;

      return rank(a) - rank(b);
    })
    .map(([severity, count]) => `${count} ${severity}`)
    .join(', ');
}

/**
 * One line that names a vulnerable `next`, its advisories and the fix, for example
 * ``next 16.4.2 has 7 security advisories (7 moderate); run `pnpm add next@16.4.6` (no FrogBot release needed)``.
 * `undefined` when the report has no advisories.
 */
export function describeNextAdvisories(
  report: NextAdvisoryReport,
  dir: string,
): string | undefined {
  const { advisories, fix, peerRange, version } = report;

  if (!advisories.length) return undefined;

  const found = `next ${version} has ${advisories.length} security ${advisories.length === 1 ? 'advisory' : 'advisories'} (${severities(advisories)})`;

  if (!fix) {
    return `${found} and no fixed version inside @frogbotai/next's range ${peerRange}; it needs a FrogBot release`;
  }

  return `${found}; run \`${nextInstallCommand(dir, fix)}\` (no FrogBot release needed)`;
}
