import { didYouMean } from 'frogbot';

type ListedClause = string | { role: string } | ((...args: never[]) => unknown);

/** Throws when a role clause names a slug `rolesPlugin()` doesn't list, naming `where` and a listed slug spelled like it. */
export function assertListed(
  clauses: readonly ListedClause[],
  where: string,
  listed: ReadonlySet<string>,
): void {
  for (const clause of clauses) {
    const role =
      typeof clause === 'string' ? clause : typeof clause === 'object' ? clause.role : undefined;

    if (role === undefined || listed.has(role)) continue;

    throw new Error(
      `[plugin-roles] Role '${role}' on ${where} is not listed in rolesPlugin().${didYouMean(role, [...listed])}`,
    );
  }
}
