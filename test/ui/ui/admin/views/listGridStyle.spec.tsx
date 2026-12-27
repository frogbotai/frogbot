import { act, cleanup, render } from '@testing-library/react';
import { StrictMode } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@payloadcms/ui', () => ({
  useServerFunctions: () => ({ serverFunction: () => Promise.resolve() }),
  useTranslation: () => ({ t: (key: string) => key }),
}));

const { ListGrid, ListGridProvider, useListGrid } =
  await import('../../../../../packages/ui/src/admin/views/List/grid/ListGrid.client');

type Widths = Record<string, number>;

const settings = (defaultWidths: Widths) => ({
  defaultWidths,
  phoneLayout: 'table' as const,
  preferenceKey: 'collection-tasks-view-list',
  rowHeight: 'default' as const,
  startHeight: 'default' as const,
  widths: {},
});

let resize: (accessor: string, width: number) => void = () => undefined;

function Resizer() {
  resize = useListGrid().resize;

  return null;
}

function Grid({ widths }: { widths: Widths }) {
  return (
    <ListGridProvider settings={settings(widths)}>
      <ListGrid>
        <div className="table">
          <table>
            <thead>
              <tr>
                {Object.keys(widths).map((column) => (
                  <th data-column={column} key={column} />
                ))}
              </tr>
            </thead>
          </table>
        </div>
      </ListGrid>
      <Resizer />
    </ListGridProvider>
  );
}

const styleText = (container: Element) => container.querySelector('style')?.textContent ?? '';

const widthsIn = (css: string) =>
  [...css.matchAll(/\[data-column="([^"]+)"\][^{]*\{width:(\d+)px/g)].map(([, name, width]) => [
    name,
    Number(width),
  ]);

function scrollPadding(table: Element): string | undefined {
  return [...document.querySelectorAll('style')]
    .flatMap((style) => [
      ...(style.textContent ?? '').matchAll(/([^{}]+)\{scroll-padding-inline-start:([^}]+)\}/g),
    ])
    .filter(([, selector = '']) => table.matches(selector))
    .at(-1)?.[2];
}

declare const jsdom: { virtualConsole: { removeAllListeners: (event: string) => void } };

const errors = vi.fn();

beforeEach(() => {
  jsdom.virtualConsole.removeAllListeners('jsdomError');
  errors.mockClear();
  vi.spyOn(console, 'error').mockImplementation(errors);
});

afterEach(() => {
  cleanup();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe('ListGrid column widths', () => {
  it('gives each of two lists on a page the scroll padding of its own first column', () => {
    const { container } = render(
      <>
        <Grid widths={{ name: 320 }} />
        <Grid widths={{ name: 100 }} />
      </>,
    );

    expect([...container.querySelectorAll('.table')].map(scrollPadding)).toEqual([
      '320px',
      '100px',
    ]);
  });

  it('follows columns that are added, removed and reordered after a resize', () => {
    const { container, rerender } = render(
      <StrictMode>
        <Grid widths={{ name: 320, status: 140 }} />
      </StrictMode>,
    );

    act(() => resize('name', 400));

    for (const [widths, shown] of [
      [
        { status: 140, name: 320 },
        [
          ['status', 140],
          ['name', 400],
        ],
      ],
      [
        { name: 320, 7: 90, status: 140 },
        [
          ['7', 90],
          ['name', 400],
          ['status', 140],
        ],
      ],
      [{ name: 320 }, [['name', 400]]],
      [
        { name: 320, status: 140 },
        [
          ['name', 400],
          ['status', 140],
        ],
      ],
    ] as [Widths, [string, number][]][]) {
      rerender(
        <StrictMode>
          <Grid widths={widths} />
        </StrictMode>,
      );

      expect(widthsIn(styleText(container))).toEqual(shown);
    }
  });

  it('keeps every width when the browser drops a rule it cannot read', () => {
    const { container } = render(<Grid widths={{ name: 320, status: 140 }} />);
    const style = container.querySelector('style')!;

    vi.spyOn(style, 'sheet', 'get').mockReturnValue({
      cssRules: [{ cssRules: [] }],
    } as unknown as CSSStyleSheet);

    act(() => resize('status', 222));
    act(() => resize('status', 223));

    expect(widthsIn(styleText(container))).toEqual([
      ['name', 320],
      ['status', 223],
    ]);
  });

  it('hydrates the widths the server sent', async () => {
    const container = document.createElement('div');
    const page = <Grid widths={{ name: 320, status: 140 }} />;

    container.innerHTML = renderToString(page);
    document.body.append(container);

    expect(widthsIn(styleText(container))).toEqual([
      ['name', 320],
      ['status', 140],
    ]);

    const root = await act(() => hydrateRoot(container, page));

    act(() => resize('status', 222));

    expect(widthsIn(styleText(container))).toEqual([
      ['name', 320],
      ['status', 222],
    ]);
    expect(errors).not.toHaveBeenCalled();

    act(() => root.unmount());
  });

  it('writes no style text while a column is dragged', () => {
    const { container } = render(<Grid widths={{ name: 320, status: 140 }} />);
    const style = container.querySelector('style')!;
    const rule = (sizes: Record<string, string>) => ({
      style: {
        getPropertyValue: (name: string) => sizes[name] ?? '',
        setProperty: (name: string, value: string) => (sizes[name] = value),
      },
    });

    const sizes: Record<string, string>[] = [{}, {}, {}];

    vi.spyOn(style, 'sheet', 'get').mockReturnValue({
      cssRules: [{ cssRules: sizes.map(rule) }],
    } as unknown as CSSStyleSheet);

    const before = styleText(container);

    for (const width of [150, 180, 210]) act(() => resize('status', width));

    expect(styleText(container)).toBe(before);
    expect(sizes[2]).toEqual({ 'max-width': '210px', 'min-width': '210px', width: '210px' });
  });
});
