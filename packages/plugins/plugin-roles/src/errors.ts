export function distance(left: string, right: string): number {
  const row = Array.from({ length: right.length + 1 }, (_, index) => index);

  for (let leftIndex = 1; leftIndex <= left.length; leftIndex += 1) {
    let previous = row[0];
    row[0] = leftIndex;

    for (let rightIndex = 1; rightIndex <= right.length; rightIndex += 1) {
      const current = row[rightIndex];

      row[rightIndex] = Math.min(
        row[rightIndex] + 1,
        row[rightIndex - 1] + 1,
        previous + (left[leftIndex - 1] === right[rightIndex - 1] ? 0 : 1),
      );

      previous = current;
    }
  }

  return row[right.length];
}

export function nearest(target: string, candidates: Iterable<string>): string | undefined {
  return [...candidates].sort((a, b) => distance(a, target) - distance(b, target))[0];
}

type ListedClause = string | { role: string } | ((...args: never[]) => unknown);

/** Throws when a role clause names a slug `rolesPlugin()` doesn't list, naming `where` and the nearest listed slug. */
export function assertListed(
  clauses: readonly ListedClause[],
  where: string,
  listed: ReadonlySet<string>,
): void {
  for (const clause of clauses) {
    const role =
      typeof clause === 'string' ? clause : typeof clause === 'object' ? clause.role : undefined;

    if (role === undefined || listed.has(role)) continue;
    const suggestion = nearest(role, listed);

    throw new Error(
      `[plugin-roles] Role '${role}' on ${where} is not listed in rolesPlugin()${suggestion ? `; did you mean '${suggestion}'?` : '.'}`,
    );
  }
}
