'use client';

import { useState } from 'react';

import type { FileViewerProps } from '../file-viewers.js';
import { formatCount, ViewerNotice } from './notice.js';
import { useOffice } from './use-office.js';

export default function ExcelViewer({ caps, file }: FileViewerProps) {
  const [picked, setPicked] = useState<{ blob: Blob; index: number }>();
  const limit = caps.rows ?? 1000;
  const byteLimit = caps.bytes ?? Infinity;
  const tooLarge = file.blob.size > byteLimit;
  const result = useOffice({ blob: file.blob, kind: 'excel', limit, skip: tooLarge });
  const active = picked?.blob === file.blob ? picked.index : 0;

  if (tooLarge) {
    return (
      <ViewerNotice>
        This file is over {formatCount(byteLimit)} bytes, too large to preview. Download it to open
        it.
      </ViewerNotice>
    );
  }

  if (!result || 'files' in result || 'html' in result) return null;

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
              onClick={() => setPicked({ blob: file.blob, index })}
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
