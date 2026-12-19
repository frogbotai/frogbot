import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@payloadcms/ui', () => ({
  Link: ({ children, className, href }: { children: ReactNode; className: string; href: string }) =>
    createElement('a', { className, href }, children),
}));

const { withRowIds } = await import('../../../../../packages/ui/src/admin/views/List/rowIds.js');

type Column = {
  accessor?: string;
  active?: boolean;
  isLinkedColumn?: boolean;
  renderedCells: ReactNode[];
};

function Table({ columns }: { columns: Column[]; data: unknown[] }) {
  return createElement(
    'table',
    null,
    columns.map((column, index) =>
      createElement(
        'tr',
        { className: `col-${column.accessor}`, key: index },
        column.renderedCells,
      ),
    ),
  );
}

const cells = (...texts: string[]) => texts.map((text, key) => createElement('i', { key }, text));

const title = {
  accessor: 'title',
  href: (row: { id?: unknown }) =>
    row.id === 'b' ? undefined : `/admin/collections/tasks/${String(row.id)}`,
};

const titled = (columns: Column[]) =>
  createElement(Table, { columns, data: [{ id: 'a' }, { id: 'b' }] });

const status: Column = {
  accessor: 'status',
  active: true,
  isLinkedColumn: true,
  renderedCells: cells('Todo', 'Done'),
};

function section(heading: false | string) {
  return createElement(
    'div',
    { className: 'table-wrap' },
    heading && createElement('h4', null, heading),
    createElement(
      'div',
      null,
      createElement(Table, {
        columns: [{ active: true, renderedCells: cells('A', 'B') }],
        data: [{ id: 'a' }, { id: 'b' }],
      }),
    ),
  );
}

afterEach(() => vi.restoreAllMocks());

describe('withRowIds', () => {
  it('puts each row id in its first cell', () => {
    const html = renderToStaticMarkup(withRowIds(section(false)));

    expect(html).toContain('data-row-id="a"');
    expect(html).toContain('data-row-id="b"');
  });

  it('links each title cell when another column comes first', () => {
    const html = renderToStaticMarkup(
      withRowIds(
        titled([status, { accessor: 'title', active: true, renderedCells: cells('A', 'B') }]),
        { title },
      ),
    );

    expect(html).toContain(
      '<tr class="col-title"><a class="fb-title-link" href="/admin/collections/tasks/a"><i>A</i></a><i>B</i></tr>',
    );
    expect(html).toContain('data-row-id="a"');
  });

  it("leaves the title alone when it is Payload's linked column, or not shown", () => {
    const first = renderToStaticMarkup(
      withRowIds(
        titled([
          { accessor: 'title', active: true, isLinkedColumn: true, renderedCells: cells('A', 'B') },
        ]),
        { title },
      ),
    );

    const hidden = renderToStaticMarkup(
      withRowIds(
        titled([status, { accessor: 'title', active: false, renderedCells: cells('A', 'B') }]),
        { title },
      ),
    );

    expect(first).not.toContain('fb-title-link');
    expect(hidden).not.toContain('fb-title-link');
  });

  it("keeps a section's static children free of React key warnings", () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    renderToStaticMarkup(withRowIds(section(false)));
    renderToStaticMarkup(withRowIds(section('Heading')));

    renderToStaticMarkup(
      withRowIds(
        titled([status, { accessor: 'title', active: true, renderedCells: cells('A', 'B') }]),
        { title },
      ),
    );

    expect(error.mock.calls.flat().join(' ')).not.toContain('unique "key"');
  });
});
