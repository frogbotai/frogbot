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

  it('puts its notices above the table, which scrolls on its own so the header sticks', async () => {
    const rows = Array.from({ length: 20 }, (_, index) => `n${index},x`).join('\n');
    const { container } = render(
      <CsvViewer caps={{ rows: 5 }} file={csvFile(`name,city\n${rows}`)} />,
    );

    const notice = await screen.findByRole('note');
    const scroller = container.querySelector('.fb-file-view__table')!;

    expect(container.firstElementChild?.className).toBe('fb-file-view--csv');
    expect(scroller.contains(notice)).toBe(false);
    expect(
      notice.compareDocumentPosition(scroller) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("says the file can't be read when reading its text fails", async () => {
    const blob = new Blob(['a,b']);

    blob.slice = () => ({ text: () => Promise.reject(new Error('gone')) }) as unknown as Blob;

    render(<CsvViewer caps={{}} file={{ ...csvFile(''), blob }} />);

    expect(await screen.findByText("This file couldn't be read.")).toBeTruthy();
  });
});
