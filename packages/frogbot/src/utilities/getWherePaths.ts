/** Every field path a `where` names, including those inside `and` and `or`. */
export function getWherePaths(where: unknown): string[] {
  const paths = new Set<string>();

  function visit(predicate: unknown): void {
    if (!predicate || typeof predicate !== 'object') return;

    for (const [key, value] of Object.entries(predicate)) {
      if (['and', 'or'].includes(key.toLowerCase()) && Array.isArray(value)) {
        for (const item of value) visit(item);

        continue;
      }

      paths.add(key);
    }
  }

  visit(where);

  return [...paths];
}
