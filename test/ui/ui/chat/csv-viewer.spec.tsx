import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import CsvViewer from '../../../../packages/ui/src/chat/panel/viewers/csv';
import { parseCsv, sniffDelimiter } from '../../../../packages/ui/src/chat/panel/viewers/csv-parse';
import { utf8Boundary } from '../../../../packages/ui/src/chat/panel/viewers/notice';
import { ROW_HEIGHT } from '../../../../packages/ui/src/chat/panel/viewers/virtual-table';

function csvFile(text: BlobPart, mediaType = 'text/csv') {
  return { blob: new Blob([text]), mediaType, name: 'data.csv', url: 'blob:data' };
}

function status() {
  return screen.getByRole('note').textContent;
}

describe('CSV viewer', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('keeps the first columns of a row, says it cut the rest, and counts them all', () => {
    const parsed = parseCsv(','.repeat(4_999), ',', 10, true, 200);

    expect(parsed.rows[0]).toHaveLength(200);
    expect(parsed.wide).toBe(true);
    expect(parsed.width).toBe(5_000);
    expect(parseCsv('a,b\n1,2', ',', 10, true, 200)).toMatchObject({ wide: false, width: 2 });
  });

  it('shows the first 200 columns of a wide file and says how many there are', async () => {
    const header = Array.from({ length: 1_000 }, (_, index) => `c${index}`).join(',');

    render(<CsvViewer caps={{ columns: 200 }} file={csvFile(`${header}\n1,2`)} />);

    await waitFor(() => expect(status()).toBe('1 row · 200 of 1,000 columns'));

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

  it('says it is reading while the worker parses', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });

    vi.stubGlobal(
      'Worker',
      class {
        postMessage() {}

        terminate() {}
      },
    );

    render(<CsvViewer caps={{}} file={csvFile('name,city\nAda,London')} />);

    await act(() => vi.advanceTimersByTimeAsync(200));

    expect(screen.getByRole('status').textContent).toBe('Reading rows…');
  });

  it('keeps 10,000 rows under the header, says how many it left out, and draws only those in view', async () => {
    const rows = Array.from({ length: 12_000 }, (_, index) => `n${index},x`).join('\n');
    const { container } = render(
      <CsvViewer caps={{ rows: 10_000 }} file={csvFile(`name,city\n${rows}`)} />,
    );

    await waitFor(() => expect(status()).toBe('10,000 of 12,000 rows · 2 columns'));

    const table = container.querySelector('table')!;
    const drawn = container.querySelectorAll('tbody tr:not(.fb-file-view__spacer)');

    expect(screen.getByRole('region', { name: 'data.csv' }).tabIndex).toBe(0);
    expect(table.getAttribute('aria-rowcount')).toBe('10001');
    expect(drawn.length).toBeGreaterThan(0);
    expect(drawn.length).toBeLessThan(100);
    expect(screen.queryByRole('cell', { name: 'n9999' })).toBeNull();
  });

  it('draws the rows a scroll brings into view, numbered, under a header that stays put', async () => {
    const rows = Array.from({ length: 5_000 }, (_, index) => `n${index},x`).join('\n');
    const { container } = render(<CsvViewer caps={{}} file={csvFile(`name,city\n${rows}`)} />);

    await waitFor(() => expect(status()).toBe('5,000 rows · 2 columns'));

    const scroller = container.querySelector<HTMLElement>('.fb-file-view__table')!;

    Object.defineProperty(scroller, 'scrollTop', {
      configurable: true,
      value: 3_000 * ROW_HEIGHT,
    });

    fireEvent.scroll(scroller);

    const cell = await screen.findByRole('cell', { name: 'n3000' });
    const row = cell.closest('tr')!;

    expect(row.getAttribute('aria-rowindex')).toBe('3002');
    expect(row.querySelector('.fb-file-view__row-number')?.textContent).toBe('3001');
    expect(screen.queryByRole('cell', { name: 'n0' })).toBeNull();
    expect(scroller.contains(screen.getByRole('columnheader', { name: 'name' }))).toBe(true);
    expect(screen.getByRole('columnheader', { name: 'name' }).closest('thead')).toBeTruthy();
  });

  it('puts its status above the table, which scrolls on its own so the header sticks', async () => {
    const rows = Array.from({ length: 20 }, (_, index) => `n${index},x`).join('\n');
    const { container } = render(
      <CsvViewer caps={{ rows: 5 }} file={csvFile(`name,city\n${rows}`)} />,
    );

    const note = await screen.findByRole('note');
    const scroller = container.querySelector('.fb-file-view__table')!;

    expect(container.firstElementChild?.className).toBe('fb-file-view--csv');
    expect(scroller.contains(note)).toBe(false);
    expect(note.compareDocumentPosition(scroller) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    await waitFor(() => expect(note.textContent).toBe('5 of 20 rows · 2 columns'));
  });

  it('sniffs semicolons and pipes in a .csv, but splits a .tsv on tabs', async () => {
    const { unmount } = render(<CsvViewer caps={{}} file={csvFile('name;city\nAda;Paris, FR')} />);

    expect(await screen.findByRole('cell', { name: 'Paris, FR' })).toBeTruthy();

    unmount();

    render(
      <CsvViewer
        caps={{}}
        file={csvFile('name\tcity\nAda\tParis; FR', 'text/tab-separated-values')}
      />,
    );

    expect(await screen.findByRole('cell', { name: 'Paris; FR' })).toBeTruthy();
  });

  it('picks the delimiter that splits every line the same way', () => {
    expect(sniffDelimiter('a,b,c\n1,2,3\n')).toBe(',');
    expect(sniffDelimiter('a;b;c\n1;2,5;3\n4;5;6')).toBe(';');
    expect(sniffDelimiter('a|b\n1|2')).toBe('|');
    expect(sniffDelimiter('a\tb\n1\t2')).toBe('\t');
    expect(sniffDelimiter('"x;y;z",b\n"1;2;3",2')).toBe(',');
    expect(sniffDelimiter('just one column\nand more')).toBe(',');
  });

  it('drops a byte order mark from the first header', async () => {
    render(<CsvViewer caps={{}} file={csvFile('﻿name,city\nAda,London')} />);

    expect(await screen.findByRole('columnheader', { name: 'name' })).toBeTruthy();
  });

  it('cuts at the byte cap without splitting a character or a row', async () => {
    const text = 'name,city\nAda,Zürich\nBo,Montréal\n';
    const cap = new TextEncoder().encode(text).indexOf(0xa9);

    render(<CsvViewer caps={{ bytes: cap }} file={csvFile(text)} />);

    expect(await screen.findByRole('cell', { name: 'Zürich' })).toBeTruthy();
    expect(screen.queryByText(/�/)).toBeNull();
    expect(screen.queryByRole('cell', { name: /^Montr/ })).toBeNull();

    await waitFor(() => expect(status()).toMatch(/^1 row · 2 columns · first \d+ bytes read$/));
  });

  it('never ends a cut in the middle of a UTF-8 character', () => {
    const bytes = new TextEncoder().encode('aé😀');

    expect(utf8Boundary(bytes)).toBe(bytes.length);
    expect(utf8Boundary(bytes.subarray(0, 2))).toBe(1);
    expect(utf8Boundary(bytes.subarray(0, 5))).toBe(3);
    expect(utf8Boundary(bytes.subarray(0, 3))).toBe(3);
  });

  it("says the file can't be read when reading its bytes fails", async () => {
    const blob = new Blob(['a,b']);

    blob.slice = () =>
      ({ arrayBuffer: () => Promise.reject(new Error('gone')) }) as unknown as Blob;

    render(<CsvViewer caps={{}} file={{ ...csvFile(''), blob }} />);

    expect(await screen.findByText("This file couldn't be read.")).toBeTruthy();
  });
});
