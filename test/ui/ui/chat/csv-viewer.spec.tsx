import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import CsvViewer from '../../../../packages/ui/src/chat/panel/viewers/csv';
import { parseCsv } from '../../../../packages/ui/src/chat/panel/viewers/csv-parse';

function csvFile(text: string) {
  return { blob: new Blob([text]), mediaType: 'text/csv', name: 'data.csv', url: 'blob:data' };
}

describe('CSV viewer', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('keeps the first columns of a row and says it cut the rest', () => {
    const parsed = parseCsv(','.repeat(5_000), ',', 10, true, 200);

    expect(parsed.rows[0]).toHaveLength(200);
    expect(parsed.wide).toBe(true);
    expect(parseCsv('a,b\n1,2', ',', 10, true, 200).wide).toBe(false);
  });

  it('shows the first 200 columns of a wide file', async () => {
    const header = Array.from({ length: 1_000 }, (_, index) => `c${index}`).join(',');

    render(<CsvViewer caps={{ columns: 200 }} file={csvFile(`${header}\n1,2`)} />);

    expect(await screen.findByText('Showing the first 200 columns.')).toBeTruthy();
    expect(screen.getAllByRole('columnheader')).toHaveLength(200);
  });

  it('parses on the page when the browser blocks the worker', async () => {
    vi.stubGlobal(
      'Worker',
      class {
        onerror?: (event: Event) => void;

        postMessage() {
          queueMicrotask(() => this.onerror?.(new Event('error')));
        }

        terminate() {}
      },
    );

    render(<CsvViewer caps={{}} file={csvFile('name,city\nAda,London')} />);

    expect(await screen.findByRole('cell', { name: 'London' })).toBeTruthy();
  });
});
