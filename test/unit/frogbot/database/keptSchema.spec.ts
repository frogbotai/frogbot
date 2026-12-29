import { describe, expect, it } from 'vitest';

import {
  keepLiveSchema,
  keptSummary,
  type RawTable,
} from '../../../../packages/frogbot/src/database/keptSchema.js';

const table = (name: string) => ({ kind: 'table' as const, table: name });
const column = (name: string, field: string) => ({
  kind: 'column' as const,
  table: name,
  column: field,
});

describe('keptSummary', () => {
  it('says nothing when nothing was kept', () => {
    expect(keptSummary([])).toEqual([]);
  });

  it('names every kept column and table in one line', () => {
    expect(
      keptSummary([column('deals', 'company'), column('deals', 'fax'), table('notes')]),
    ).toEqual([
      'Schema sync kept 2 removed columns and 1 removed table with their data, hidden: deals.company, deals.fax, notes. Nothing is deleted; a field or collection added back shows its data again.',
    ]);
  });

  it("leaves out internal and version tables, and a kept table's own sub-tables", () => {
    expect(
      keptSummary([
        table('payload_jobs'),
        table('frogbot_kv'),
        table('_notes_v'),
        table('notes'),
        table('notes_rels'),
      ]),
    ).toEqual([
      'Schema sync kept 1 removed table with their data, hidden: notes. Nothing is deleted; a field or collection added back shows its data again.',
    ]);
  });
});

describe('keepLiveSchema', () => {
  const live = new Map(
    [
      { name: 'empty', rows: 0 },
      { name: 'filled', rows: 3 },
    ].map((each) => [
      each.name,
      { ...each, columns: [{ name: 'id', notNull: true }], foreignKeys: [], indexes: [] },
    ]),
  );

  const code = (name: string): RawTable => ({
    name,
    columns: {
      id: { name: 'id', type: 'integer', primaryKey: true },
      region: { name: 'region', type: 'text', notNull: true },
      stage: { name: 'stage', type: 'text', notNull: true, default: 'lead' },
    },
  });

  it.each([
    { rule: 'only on an empty table', canRequire: ({ rows }: { rows: number }) => rows === 0 },
    { rule: 'never', canRequire: () => false },
  ])('requires a new column with no default when canRequire says $rule', ({ canRequire }) => {
    const tables = { empty: code('empty'), filled: code('filled') };

    const kept = keepLiveSchema({
      tables,
      live,
      keptColumn: ({ name }) => ({ name, type: 'text' }),
      canRequire,
    });

    expect(kept).toEqual([]);
    expect(tables.empty.columns.region.notNull).toBe(canRequire({ rows: 0 }));
    expect(tables.filled.columns.region.notNull).toBe(false);
    expect(tables.filled.columns.stage.notNull).toBe(true);
  });
});
