import { AsyncLocalStorage } from 'node:async_hooks';

import type { ExportAfterHook, ExportBeforeHook } from '@payloadcms/plugin-import-export/types';
import { parse } from 'csv-parse/sync';
import type { FrogBotRequest } from 'frogbot';

import { decodeText, encodeCell, mergeColumns, type Row } from './exportColumns.js';

type ExportHooks = { after?: ExportAfterHook; before?: ExportBeforeHook };

type BatchArgs = Parameters<ExportBeforeHook>[0];

type ExportFile = {
  batches: Buffer[];
  columns: Set<string>;
  format?: BatchArgs['format'];
  keepsMissingColumns: boolean;
};

type CsvBatch = { columns: string[]; rows: string[][] };

const active = new AsyncLocalStorage<ExportFile | undefined>();

/**
 * Hooks that turn a saved export's rows into text batch by batch, so the engine never holds them
 * all as objects. Previews and downloads get the app's own hooks.
 */
export function exportFileHooks(hooks: ExportHooks = {}): ExportHooks {
  return {
    get before() {
      const file = active.getStore();

      return file ? (args: BatchArgs) => takeBatch({ args, file, hooks }) : hooks.before;
    },
    get after() {
      return active.getStore() ? undefined : hooks.after;
    },
  };
}

/** Runs one saved export with its rows kept as text, until `attachExportFile` puts them together. */
export function withExportFile<T>(run: () => Promise<T>): Promise<T> {
  return active.run({ batches: [], columns: new Set(), keepsMissingColumns: true }, run);
}

/** Puts the export's rows in the file the engine made without them. */
export function attachExportFile(req: FrogBotRequest): void {
  const file = active.getStore();

  if (!file?.format || !req.file) return;

  const parts = file.format === 'csv' ? csvParts(file, req.file.data) : jsonParts(file);
  const data = Buffer.concat(parts);

  file.format = undefined;
  file.batches = [];
  req.file = { ...req.file, data, size: data.length };
}

type TakeBatchProps = { args: BatchArgs; file: ExportFile; hooks: ExportHooks };

async function takeBatch({ args, file, hooks: { after, before } }: TakeBatchProps): Promise<Row[]> {
  file.format = args.format;

  const data = before ? await active.run(undefined, async () => before(args)) : args.data;

  if (data.length === 0) return [];

  file.keepsMissingColumns = !before;

  const columns = [...new Set(data.flatMap(Object.keys))];

  if (args.format === 'csv') columns.forEach((column) => file.columns.add(column));

  if (after) await active.run(undefined, async () => after({ ...args, data }));

  const text =
    args.format === 'csv'
      ? JSON.stringify({
          columns,
          rows: data.map((row) => columns.map((column) => encodeCell(row[column]))),
        } satisfies CsvBatch)
      : data.map((row) => JSON.stringify(row)).join(',\n');

  file.batches.push(Buffer.from(text));

  return [];
}

function jsonParts({ batches }: ExportFile): Buffer[] {
  const separator = Buffer.from(',\n');

  return [
    Buffer.from('['),
    ...batches.flatMap((batch, index) => (index ? [separator, batch] : [batch])),
    Buffer.from(']'),
  ];
}

function csvParts(file: ExportFile, engineFile: Buffer): Buffer[] {
  const [header = []]: string[][] = parse(engineFile, { bom: true, to: 1 });
  const schemaColumns = header.map(decodeText);
  const merged = mergeColumns({ schemaColumns, dataColumns: file.columns });
  const columns = file.keepsMissingColumns
    ? merged
    : merged.filter((column) => file.columns.has(column));

  const parts = [Buffer.from(`\uFEFF${columns.map(encodeCell).join(',')}\n`)];

  while (file.batches.length > 0) {
    const batch = JSON.parse(file.batches.shift()!.toString()) as CsvBatch;
    const places = columns.map((column) => batch.columns.indexOf(column));

    parts.push(
      Buffer.from(
        batch.rows.map((row) => `${places.map((place) => row[place] ?? '').join(',')}\n`).join(''),
      ),
    );
  }

  return parts;
}
