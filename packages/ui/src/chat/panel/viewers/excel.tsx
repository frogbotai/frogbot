'use client';

import { useEffect, useState } from 'react';

import type { FileViewerProps } from '../file-viewers.js';
import type { ExcelResult } from './excel-read.js';
import { formatCount, ViewerNotice } from './notice.js';

function readInWorker(buffer: ArrayBuffer, limit: number, onResult: (result: ExcelResult) => void) {
  if (typeof Worker === 'undefined') {
    let active = true;

    void import('./excel-read.js')
      .then(({ readWorkbook }) => readWorkbook(buffer, limit))
      .then((result) => active && onResult(result));

    return () => {
      active = false;
    };
  }

  const worker = new Worker(new URL('./excel-worker.js', import.meta.url), { type: 'module' });

  worker.onmessage = (event: MessageEvent<ExcelResult>) => onResult(event.data);
  worker.onerror = () => onResult({ error: 'invalid' });
  worker.postMessage({ buffer, limit }, [buffer]);

  return () => worker.terminate();
}

export default function ExcelViewer({ caps, file }: FileViewerProps) {
  const [state, setState] = useState<{ blob: Blob; result: ExcelResult }>();
  const [active, setActive] = useState(0);
  const limit = caps.rows ?? 1000;
  const byteLimit = caps.bytes ?? Infinity;
  const tooLarge = file.blob.size > byteLimit;

  useEffect(() => {
    if (tooLarge) return;

    const { blob } = file;
    let stop: (() => void) | undefined;
    let cancelled = false;

    void blob.arrayBuffer().then((buffer) => {
      if (cancelled) return;

      stop = readInWorker(buffer, limit, (result) => {
        setActive(0);
        setState({ blob, result });
      });
    });

    return () => {
      cancelled = true;
      stop?.();
    };
  }, [file, limit, tooLarge]);

  if (tooLarge) {
    return (
      <ViewerNotice>
        This file is over {formatCount(byteLimit)} bytes, too large to preview. Download it to open
        it.
      </ViewerNotice>
    );
  }

  const result = state?.blob === file.blob ? state.result : undefined;

  if (!result) return null;

  if ('error' in result) {
    return (
      <ViewerNotice>
        {result.error === 'too-large'
          ? 'This spreadsheet is too large to preview. Download it to open it.'
          : "This spreadsheet couldn't be read. Download it to open it."}
      </ViewerNotice>
    );
  }

  const sheet = result.sheets[active] ?? result.sheets[0];

  if (!sheet) return <ViewerNotice>This spreadsheet has no sheets.</ViewerNotice>;

  const [header = [], ...body] = sheet.rows;
  const width = Math.max(0, ...sheet.rows.map((row) => row.length));

  return (
    <div className="fb-file-view__table fb-file-view__sheet">
      {result.sheets.length > 1 ? (
        <div aria-label="Sheets" className="fb-file-view__tabs" role="group">
          {result.sheets.map((item, index) => (
            <button
              aria-pressed={item === sheet}
              className="fb-file-view__tab"
              key={`${index}:${item.name}`}
              onClick={() => setActive(index)}
              type="button"
            >
              {item.name}
            </button>
          ))}
        </div>
      ) : null}
      {sheet.rows.length === 0 ? (
        <ViewerNotice>This sheet is empty.</ViewerNotice>
      ) : (
        <table>
          <thead>
            <tr>
              {Array.from({ length: width }, (_, index) => (
                <th key={index} scope="col">
                  {header[index] ?? ''}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {body.map((row, rowIndex) => (
              <tr key={rowIndex}>
                {Array.from({ length: width }, (_, index) => (
                  <td key={index}>{row[index] ?? ''}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {sheet.total > sheet.rows.length ? (
        <ViewerNotice>
          Showing the first {formatCount(sheet.rows.length)} of {formatCount(sheet.total)} rows.
        </ViewerNotice>
      ) : null}
    </div>
  );
}
