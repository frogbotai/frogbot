import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { StrictMode } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

if (!('PointerEvent' in window)) {
  Object.defineProperty(window, 'PointerEvent', { value: MouseEvent });
}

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

  const drag = (container: Element, column: string) => {
    const handle = container.querySelector<HTMLElement>(
      `[data-column="${column}"] .fb-list-grid__resize`,
    )!;

    fireEvent.pointerDown(handle, { button: 0, clientX: 0 });

    return {
      cancel: () => fireEvent.pointerCancel(handle),
      loseCapture: () => fireEvent.lostPointerCapture(handle),
      moveTo: (width: number) => fireEvent.pointerMove(handle, { clientX: width }),
      release: () => fireEvent.pointerUp(handle),
    };
  };

  const useLiveSheet = (container: Element, columns: number) => {
    const names = ['width', 'min-width', 'max-width'];
    const sizes = [
      new Map([['scroll-padding-inline-start', '0px']]),
      ...Array.from({ length: columns }, () => new Map(names.map((name) => [name, '0px']))),
    ];

    const sheet = {
      cssRules: [
        {
          cssRules: sizes.map((size) => ({
            style: {
              getPropertyValue: (name: string) => size.get(name) ?? '',
              setProperty: (name: string, value: string) => size.set(name, value),
            },
          })),
        },
      ],
    };

    vi.spyOn(container.querySelector('style')!, 'sheet', 'get').mockReturnValue(
      sheet as unknown as CSSStyleSheet,
    );

    return () => sizes.slice(1).map((size) => size.get('width'));
  };

  it.each(['release', 'cancel', 'loseCapture'] as const)(
    'edits the rules while a column is dragged, and writes the text on %s',
    (end) => {
      const { container } = render(<Grid widths={{ name: 320, status: 140 }} />);
      const live = useLiveSheet(container, 2);
      const before = styleText(container);
      const pointer = drag(container, 'status');

      for (const width of [150, 180, 210]) {
        pointer.moveTo(width);

        expect(live()).toEqual(['320px', `${width}px`]);
        expect(styleText(container)).toBe(before);
      }

      pointer[end]();

      expect(widthsIn(styleText(container))).toEqual([
        ['name', 320],
        ['status', 210],
      ]);

      pointer.moveTo(400);

      expect(live()).toEqual(['320px', '210px']);
    },
  );

  it('writes the text at once for a width set outside a drag', () => {
    const { container } = render(<Grid widths={{ name: 320, status: 140 }} />);

    useLiveSheet(container, 2);
    act(() => resize('status', 222));

    expect(widthsIn(styleText(container))).toEqual([
      ['name', 320],
      ['status', 222],
    ]);
  });

  it('puts the rules back when a drag ends and its widths reset in one render', () => {
    const { container } = render(<Grid widths={{ name: 320, status: 140 }} />);

    act(() => resize('status', 200));

    const live = useLiveSheet(container, 2);
    const before = styleText(container);
    const pointer = drag(container, 'status');

    pointer.moveTo(300);

    expect(live()).toEqual(['320px', '300px']);

    act(() => {
      resize('status', 200);
      pointer.release();
    });

    expect(live()).toEqual(['320px', '200px']);
    expect(styleText(container)).toBe(before);
  });

  it('writes the text during a drag when the columns change', () => {
    const { container, rerender } = render(<Grid widths={{ name: 320, status: 140 }} />);

    useLiveSheet(container, 2);
    drag(container, 'status').moveTo(200);
    rerender(<Grid widths={{ status: 140, name: 320 }} />);

    expect(widthsIn(styleText(container))).toEqual([
      ['status', 200],
      ['name', 320],
    ]);
  });

  it('writes the text when the column being dragged goes away', async () => {
    const { container, rerender } = render(<Grid widths={{ name: 320, status: 140 }} />);

    useLiveSheet(container, 2);
    drag(container, 'status').moveTo(200);

    await act(async () => {
      rerender(<Grid widths={{ name: 320 }} />);
      await Promise.resolve();
    });

    await act(async () => {
      rerender(<Grid widths={{ name: 320, status: 140 }} />);
      await Promise.resolve();
    });

    act(() => resize('name', 400));

    expect(widthsIn(styleText(container))).toEqual([
      ['name', 400],
      ['status', 200],
    ]);
  });

  it('leaves the text alone when it is already right and the browser cannot give its rules', () => {
    const { container, rerender } = render(<Grid widths={{ name: 320 }} />);
    const write = vi.spyOn(container.querySelector('style')!, 'textContent', 'set');

    rerender(<Grid widths={{ name: 320 }} />);

    expect(write).not.toHaveBeenCalled();
  });
});
