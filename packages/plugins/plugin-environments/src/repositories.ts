import type { Repository } from './types.js';

export type Checkout = Repository & { directory: string };

function repositoryURL(value: string): URL | undefined {
  if (typeof value !== 'string' || !/^https:\/\/[^/]+\//i.test(value) || /[\\\s?#]/.test(value)) {
    return;
  }

  if (value.split('/')[2].includes('@') || /\/(?:\.|%2e){1,2}(?:\/|$)/i.test(value)) return;

  try {
    const parsed = new URL(value);

    if (!parsed.username && !parsed.password && /[^/]/.test(parsed.pathname)) return parsed;
  } catch {
    return;
  }
}

/** Validate in the editor and again on the server before creating a machine. */
export function resolveRepositories(repositories: readonly Repository[]): Checkout[] {
  if (!Array.isArray(repositories)) {
    throw new Error('Repositories must be a list.');
  }

  const directories = new Set<string>();

  return Array.from(repositories, (repo: Repository, index) => {
    const label = `Repository ${index + 1}`;
    const parsed = repositoryURL(repo?.url);

    if (!parsed) {
      throw new Error(`${label} needs an HTTPS clone URL without credentials, query or fragment.`);
    }

    if (Object.keys(repo).some((key) => !['url', 'branch', 'directory'].includes(key))) {
      throw new Error(`${label} accepts only url, branch and directory.`);
    }

    const { branch } = repo;

    if (
      branch !== undefined &&
      (typeof branch !== 'string' ||
        !/^[\w./-]+$/.test(branch) ||
        branch.startsWith('-') ||
        branch.endsWith('.') ||
        branch.includes('..') ||
        branch === 'HEAD' ||
        branch.split('/').some((part) => !part || part.startsWith('.') || part.endsWith('.lock')))
    ) {
      throw new Error(`${label} needs a valid branch name.`);
    }

    const url = parsed.href.replace(/\/+$/, '');
    const directory =
      repo.directory === undefined
        ? url.slice(url.lastIndexOf('/') + 1).replace(/\.git$/i, '')
        : repo.directory;

    if (typeof directory !== 'string' || !/^\w[\w.-]{0,254}$/.test(directory)) {
      throw new Error(
        `${label} needs a single folder name starting with a letter, number or underscore. Dashes and dots are allowed inside.`,
      );
    }

    const key = directory.toLowerCase();

    if (directories.has(key)) throw new Error(`${label} needs a unique folder name.`);

    directories.add(key);

    return { url, ...(branch === undefined ? {} : { branch }), directory };
  });
}
