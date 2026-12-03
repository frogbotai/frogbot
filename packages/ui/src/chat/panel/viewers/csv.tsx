'use client';

import { useEffect, useState } from 'react';

import type { FileViewerProps } from '../file-viewers.js';
import { type CsvRows, parseCsv } from './csv-parse.js';
import { formatCount, useFileText, ViewerNotice } from './notice.js';

const FIRST_ROWS = 100;

type Parse = (rows: CsvRows) => void;

function parseInWorker(text: string, delimiter: string, limit: number, onRows: Parse) {
  if (typeof Worker === 'undefined' || typeof URL.createObjectURL !== 'function') {
    onRows(parseCsv(text, delimiter, FIRST_ROWS, false));
    onRows(parseCsv(text, delimiter, limit, true));

    return () => undefined;
  }

  const source = `const parse = ${parseCsv.toString()};
self.onmessage = (event) => {
  const { text, delimiter, first, limit } = event.data;
  self.postMessage(parse(text, delimiter, first, false));
  self.postMessage(parse(text, delimiter, limit, true));
};`;

  const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
  const worker = new Worker(url);

  worker.onmessage = (event: MessageEvent<CsvRows>) => onRows(event.data);
  worker.postMessage({ delimiter, first: FIRST_ROWS, limit, text });

  return () => {
    worker.terminate();
    URL.revokeObjectURL(url);
  };
}

export default function CsvViewer({ caps, file }: FileViewerProps) {
  const loaded = useFileText(file.blob, caps.bytes);
  const [parsed, setParsed] = useState<{ text: string; rows: CsvRows }>();
  const limit = caps.rows ?? 1000;
  const delimiter = file.mediaType === 'text/tab-separated-values' ? '\t' : ',';

  useEffect(() => {
    if (!loaded) return;

    const { text } = loaded;

    return parseInWorker(text, delimiter, limit, (rows) => setParsed({ rows, text }));
  }, [delimiter, limit, loaded]);

  const rows = parsed && parsed.text === loaded?.text ? parsed.rows : undefined;

  if (!rows) return null;

  const [header = [], ...body] = rows.rows;
  const total = rows.total;

  return (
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
    </div>
  );
}
