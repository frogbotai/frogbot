'use client';

import { useEffect, useState } from 'react';

import type { FileViewerProps } from '../file-viewers.js';
import { type CsvRows, parseCsv } from './csv-parse.js';
import {
  formatCount,
  useFileText,
  ViewerLoading,
  ViewerNotice,
  ViewerReadFailed,
} from './notice.js';

const FIRST_ROWS = 100;

type Parse = (rows: CsvRows) => void;

type CsvParseProps = { columns: number; delimiter: string; limit: number; text: string };

function parseHere({ columns, delimiter, limit, text }: CsvParseProps, onRows: Parse) {
  onRows(parseCsv(text, delimiter, FIRST_ROWS, false, columns));
  onRows(parseCsv(text, delimiter, limit, true, columns));
}

function parseInWorker(props: CsvParseProps, onRows: Parse) {
  if (typeof Worker === 'undefined' || typeof URL.createObjectURL !== 'function') {
    parseHere(props, onRows);

    return () => undefined;
  }

  const source = `const parse = ${parseCsv.toString()};
self.onmessage = (event) => {
  const { text, delimiter, first, limit, columns } = event.data;
  self.postMessage(parse(text, delimiter, first, false, columns));
  self.postMessage(parse(text, delimiter, limit, true, columns));
};`;

  const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
  const worker = new Worker(url);

  const stop = () => {
    worker.terminate();
    URL.revokeObjectURL(url);
  };

  worker.onmessage = (event: MessageEvent<CsvRows>) => {
    onRows(event.data);
    if (event.data.total !== undefined) stop();
  };

  worker.onerror = worker.onmessageerror = () => {
    stop();
    parseHere(props, onRows);
  };

  worker.postMessage({ ...props, first: FIRST_ROWS });

  return stop;
}

export default function CsvViewer({ caps, file }: FileViewerProps) {
  const loaded = useFileText(file.blob, caps.bytes);
  const [parsed, setParsed] = useState<{ text: string; rows: CsvRows }>();
  const limit = caps.rows ?? 1000;
  const columns = caps.columns ?? 200;
  const delimiter = file.mediaType === 'text/tab-separated-values' ? '\t' : ',';

  useEffect(() => {
    if (!loaded || loaded.failed) return;

    const { text } = loaded;

    return parseInWorker({ columns, delimiter, limit, text }, (rows) => setParsed({ rows, text }));
  }, [columns, delimiter, limit, loaded]);

  const rows = parsed && parsed.text === loaded?.text ? parsed.rows : undefined;

  if (loaded?.failed) return <ViewerReadFailed />;

  if (!rows) return <ViewerLoading />;

  const [header = [], ...body] = rows.rows;
  const total = rows.total;

  return (
    <div className="fb-file-view--csv">
      {total !== undefined && total > rows.rows.length ? (
        <ViewerNotice>
          Showing the first {formatCount(rows.rows.length)} of {formatCount(total)} rows
          {loaded?.cut ? ' read' : ''}.
        </ViewerNotice>
      ) : loaded?.cut ? (
        <ViewerNotice>
          Showing the rows in the first {formatCount(caps.bytes ?? 0)} bytes.
        </ViewerNotice>
      ) : null}
      {rows.wide ? (
        <ViewerNotice>Showing the first {formatCount(columns)} columns.</ViewerNotice>
      ) : null}
      <div className="fb-file-view__table">
        <table>
          <thead>
            <tr>
              {header.map((cell, index) => (
                <th key={index} scope="col">
                  {cell}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {body.map((row, rowIndex) => (
              <tr key={rowIndex}>
                {row.map((cell, index) => (
                  <td key={index}>{cell}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
