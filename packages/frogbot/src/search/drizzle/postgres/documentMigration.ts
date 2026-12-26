import type { RequireDrizzleKit } from '@payloadcms/drizzle';

import type { DocumentColumn } from './documentColumns.js';

type DrizzleSnapshotJSON = Parameters<
  Awaited<ReturnType<RequireDrizzleKit>>['generateMigration']
>[0];

type SearchSnapshot = DrizzleSnapshotJSON & { frogbot?: { search?: DocumentColumn[] } };

/** A document column a database already holds, with its GIN index when it still has one. */
export type StoredColumn = Pick<DocumentColumn, 'column' | 'table'> & { index: string | null };

export function addSearchSnapshot(
  snapshot: DrizzleSnapshotJSON,
  search: DocumentColumn[],
): DrizzleSnapshotJSON {
  return search.length ? ({ ...snapshot, frogbot: { search } } as SearchSnapshot) : snapshot;
}

export function splitSearchSnapshot(
  snapshot: DrizzleSnapshotJSON,
): [snapshot: DrizzleSnapshotJSON, search: DocumentColumn[]] {
  const { frogbot, ...rest } = snapshot;

  return [rest, frogbot?.search ?? []];
}

const quote = (name: string) => `"${name.replaceAll('"', '""')}"`;

function touchesSource(statement: string, { sources, table }: DocumentColumn): boolean {
  return (
    / (DROP COLUMN|SET DATA TYPE)\b/.test(statement) &&
    statement.includes(quote(table)) &&
    sources.some((source) => statement.includes(`COLUMN ${quote(source)}`))
  );
}

const findColumn = <Column extends StoredColumn>(
  columns: Column[],
  { column, table }: StoredColumn,
): Column | undefined =>
  columns.find((candidate) => candidate.table === table && candidate.column === column);

/**
 * Wraps drizzle-kit's statements with the ones that drop stale document columns and add missing ones. A current
 * column stays when only its index differs, because adding a column rewrites the table.
 */
export function getDocumentStatements({
  next,
  previous,
  schemaName,
  statements,
}: {
  next: DocumentColumn[];
  previous: StoredColumn[];
  schemaName: string | undefined;
  statements: string[];
}): { after: string[]; before: string[] } {
  const qualify = (name: string) =>
    schemaName ? `${quote(schemaName)}.${quote(name)}` : quote(name);

  const kept = previous.filter((stored) => {
    const document = findColumn(next, stored);

    return document && !statements.some((statement) => touchesSource(statement, document));
  });

  const usedNames = new Set(kept.map(({ index }) => index));

  const before = previous
    .filter((stored) => !kept.includes(stored))
    .map(({ column, table }) => `ALTER TABLE ${qualify(table)} DROP COLUMN ${quote(column)};`);

  const renames: string[] = [];
  const additions: string[] = [];

  for (const document of next) {
    const { column, expression, index, table } = document;
    const stored = findColumn(kept, document);

    if (stored?.index === index) continue;

    if (stored?.index && !usedNames.has(index)) {
      renames.push(`ALTER INDEX ${qualify(stored.index)} RENAME TO ${quote(index)};`);
      continue;
    }

    if (stored?.index) before.push(`DROP INDEX ${qualify(stored.index)};`);

    if (!stored) {
      additions.push(
        `ALTER TABLE ${qualify(table)} ADD COLUMN ${quote(column)} tsvector GENERATED ALWAYS AS (${expression}) STORED;`,
      );
    }

    additions.push(
      `CREATE INDEX ${quote(index)} ON ${qualify(table)} USING gin (${quote(column)});`,
    );
  }

  return { after: [...renames, ...additions], before };
}
