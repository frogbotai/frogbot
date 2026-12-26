import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { type FileHandle, open, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { ExportAfterHook, ExportBeforeHook } from '@payloadcms/plugin-import-export/types';
import { parse } from 'csv-parse/sync';
import type { FrogBotRequest } from 'frogbot';

import { encodeCell, mergeColumns, type Row } from './exportColumns.js';

type ExportHooks = { after?: ExportAfterHook; before?: ExportBeforeHook };

type BatchArgs = Parameters<ExportBeforeHook>[0];

type ExportFile = {
  batches: number[];
  columns: Set<string>;
  filePath: string;
  keepsMissingColumns: boolean;
  output?: FileHandle;
  size: number;
  spool?: FileHandle;
};

type UploadFile = NonNullable<FrogBotRequest['file']>;

const active = new AsyncLocalStorage<ExportFile | undefined>();

/**
 * Hooks that send a saved export's rows to a temp file batch by batch, so the engine never holds
 * them all. Previews and downloads get the app's own hooks.
 */
export function exportFileHooks(hooks: ExportHooks = {}): ExportHooks {
  return {
    get before() {
      const file = active.getStore();

      return file ? (args: BatchArgs) => streamBatch({ args, file, hooks }) : hooks.before;
    },
    get after() {
      return active.getStore() ? undefined : hooks.after;
    },
  };
}

/** Runs one saved export with its rows going to a temp file, which the caller removes on success. */
export async function withExportFile<T>(run: (filePath: string) => Promise<T>): Promise<T> {
  const file: ExportFile = {
    batches: [],
    columns: new Set(),
    filePath: path.join(tmpdir(), `frogbot-export-${randomUUID()}`),
    keepsMissingColumns: true,
    size: 0,
  };

  try {
    try {
      return await active.run(file, () => run(file.filePath));
    } finally {
      await Promise.all([file.output?.close(), file.spool?.close()]);
    }
  } catch (err) {
    await rm(file.filePath, { force: true });

    throw err;
  } finally {
    await rm(spoolPath(file), { force: true });
  }
}

/** Points the engine's upload at the temp file, once every row is in it. */
export async function attachExportFile(req: FrogBotRequest): Promise<void> {
  const file = active.getStore();

  if (!file?.output || !req.file) return;

  if (file.spool) await writeCsv({ engineFile: req.file, file });
  else await append(file, file.size ? ']' : '[]');

  await file.output.close();
  file.output = undefined;

  req.file = {
    ...req.file,
    data: Buffer.alloc(0),
    size: file.size,
    tempFilePath: file.filePath,
  };
}

type StreamBatchProps = { args: BatchArgs; file: ExportFile; hooks: ExportHooks };

async function streamBatch({
  args,
  file,
  hooks: { after, before },
}: StreamBatchProps): Promise<Row[]> {
  const isCsv = args.format === 'csv';

  if (!file.output) {
    if (isCsv) file.spool = await open(spoolPath(file), 'wx+', 0o600);
    file.output = await open(file.filePath, 'wx', 0o600);
  }

  const data = before ? await active.run(undefined, async () => before(args)) : args.data;

  if (data.length === 0) return [];

  file.keepsMissingColumns = !before;

  if (isCsv) for (const row of data) for (const key of Object.keys(row)) file.columns.add(key);

  if (after) await active.run(undefined, async () => after({ ...args, data }));

  if (isCsv) await spoolRows(file, data);
  else {
    await append(
      file,
      `${file.size ? ',\n' : '['}${data.map((row) => JSON.stringify(row)).join(',\n')}`,
    );
  }

  return [];
}

async function spoolRows(file: ExportFile, rows: Row[]) {
  const cells = rows.map((row) =>
    Object.fromEntries(Object.entries(row).map(([key, value]) => [key, encodeCell(value)])),
  );

  const batch = Buffer.from(JSON.stringify(cells));

  await file.spool!.appendFile(batch);
  file.batches.push(batch.length);
}

async function writeCsv({ engineFile, file }: { engineFile: UploadFile; file: ExportFile }) {
  const [schemaColumns = []]: string[][] = parse(engineFile.data, { bom: true, to: 1 });
  const merged = mergeColumns({ schemaColumns, dataColumns: file.columns });
  const columns = file.keepsMissingColumns
    ? merged
    : merged.filter((column) => file.columns.has(column));

  await append(file, `\uFEFF${columns.map(encodeCell).join(',')}\n`);

  let position = 0;

  for (const length of file.batches) {
    const { buffer } = await file.spool!.read(Buffer.alloc(length), 0, length, position);
    const rows = JSON.parse(buffer.toString()) as Record<string, string>[];

    await append(
      file,
      rows.map((row) => `${columns.map((column) => row[column] ?? '').join(',')}\n`).join(''),
    );

    position += length;
  }
}

async function append(file: ExportFile, text: string) {
  const chunk = Buffer.from(text);

  await file.output!.appendFile(chunk);
  file.size += chunk.length;
}

function spoolPath({ filePath }: ExportFile): string {
  return `${filePath}.rows`;
}
