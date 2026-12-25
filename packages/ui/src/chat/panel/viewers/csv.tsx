'use client';

import { useEffect, useMemo, useState } from 'react';

import { GlowSpinner } from '../../../components/glow-spinner.js';
import { formatBytes } from '../../../lib/format-bytes.js';
import type { FileViewerProps } from '../file-viewers.js';
import { type CsvParseProps, type CsvRows, readCsv, sniffDelimiter } from './csv-parse.js';
import { useFileText, ViewerLoading, ViewerReadFailed } from './notice.js';
import { countOf, VirtualTable } from './virtual-table.js';

function startWorker(): Worker | undefined {
  try {
    return new Worker(new URL('./csv-worker.js', import.meta.url), { type: 'module' });
  } catch {
    return undefined;
  }
}

function parseInWorker(props: CsvParseProps, onRows: (rows: CsvRows) => void) {
  const worker = startWorker();

  if (!worker) {
    readCsv(props, onRows);

    return () => undefined;
  }

  worker.onmessage = (event: MessageEvent<CsvRows>) => {
    onRows(event.data);
    if (event.data.total !== undefined) worker.terminate();
  };

  worker.onerror = worker.onmessageerror = () => {
    worker.terminate();
    readCsv(props, onRows);
  };

  worker.postMessage(props);

  return () => worker.terminate();
}

function wholeRows(text: string): string {
  const end = text.lastIndexOf('\n');

  return end === -1 ? text : text.slice(0, end);
}

function statusText(rows: CsvRows, columns: number, cutAt: number | undefined) {
  const shown = Math.max(0, rows.rows.length - 1);

  if (rows.total === undefined) return `First ${countOf(shown, shown, 'row')} · reading the rest…`;

  const size = `${countOf(shown, Math.max(0, rows.total - 1), 'row')} · ${countOf(Math.min(rows.width, columns), rows.width, 'column')}`;

  return cutAt === undefined ? size : `${size} · first ${formatBytes(cutAt)} read`;
}

/**
 * CSV and TSV as a table. It reads the first `caps.bytes`, parses in a worker (the first rows,
 * then the rest), keeps `caps.rows` rows under the header and `caps.columns` columns, and draws
 * only the rows in view. A `.csv` file's delimiter is sniffed from its first lines.
 */
export default function CsvViewer({ caps, file }: FileViewerProps) {
  const loaded = useFileText(file.blob, caps.bytes);
  const [parsed, setParsed] = useState<{ text: string; rows: CsvRows }>();
  const limit = (caps.rows ?? 10_000) + 1;
  const columns = caps.columns ?? 200;
  const text = useMemo(
    () =>
      loaded && !loaded.failed ? (loaded.cut ? wholeRows(loaded.text) : loaded.text) : undefined,
    [loaded],
  );

  const delimiter = useMemo(
    () =>
      file.mediaType === 'text/tab-separated-values'
        ? '\t'
        : text === undefined
          ? ','
          : sniffDelimiter(text),
    [file.mediaType, text],
  );

  useEffect(() => {
    if (text === undefined) return;

    return parseInWorker({ columns, delimiter, limit, text }, (rows) => setParsed({ rows, text }));
  }, [columns, delimiter, limit, text]);

  const rows = parsed && parsed.text === text ? parsed.rows : undefined;

  if (loaded?.failed) return <ViewerReadFailed />;

  if (!rows) return <ViewerLoading label="Reading rows…" />;

  const [first = [], ...body] = rows.rows;

  return (
    <div className="fb-file-view--csv">
      <p
        aria-live="polite"
        className="fb-file-view__status"
        data-busy={rows.total === undefined ? '' : undefined}
        role="note"
      >
        {rows.total === undefined ? <GlowSpinner size={16} /> : null}
        {statusText(rows, columns, loaded?.cut ? caps.bytes : undefined)}
      </p>
      <VirtualTable
        header={Array.from(
          { length: Math.min(rows.width, columns) },
          (_, index) => first[index] ?? '',
        )}
        label={file.name}
        minColumnCh={4}
        rows={body}
      />
    </div>
  );
}
