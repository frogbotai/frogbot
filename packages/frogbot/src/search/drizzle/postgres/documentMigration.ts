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

const isSame = (a: StoredColumn, b: StoredColumn) =>
  a.table === b.table && a.column === b.column && a.index === b.index;

function touchesSource(statement: string, { sources, table }: DocumentColumn): boolean {
  return (
    / (DROP COLUMN|SET DATA TYPE)\b/.test(statement) &&
    statement.includes(quote(table)) &&
    sources.some((source) => statement.includes(`COLUMN ${quote(source)}`))
  );
}

/** Wraps drizzle-kit's statements with the ones that drop stale document columns and add missing ones. */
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
  const name = (table: string) =>
    schemaName ? `${quote(schemaName)}.${quote(table)}` : quote(table);

  const kept = next.filter(
    (document) =>
      previous.some((stored) => isSame(stored, document)) &&
      !statements.some((statement) => touchesSource(statement, document)),
  );

  const isKept = (stored: StoredColumn) => kept.some((document) => isSame(stored, document));

  return {
    before: previous
      .filter((stored) => !isKept(stored))
      .map(({ column, table }) => `ALTER TABLE ${name(table)} DROP COLUMN ${quote(column)};`),
    after: next
      .filter((document) => !isKept(document))
      .flatMap(({ column, expression, index, table }) => [
        `ALTER TABLE ${name(table)} ADD COLUMN ${quote(column)} tsvector GENERATED ALWAYS AS (${expression}) STORED;`,
        `CREATE INDEX ${quote(index)} ON ${name(table)} USING gin (${quote(column)});`,
      ]),
  };
}
