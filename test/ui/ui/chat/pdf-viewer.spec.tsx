import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const pdf = vi.hoisted(() => ({
  render: vi.fn(),
  textLayers: [] as { container: HTMLElement; viewport: { scale: number } }[],
  size: { height: 792, width: 612 },
}));

vi.mock('pdfjs-dist', () => ({
  TextLayer: class {
    constructor(options: { container: HTMLElement; viewport: { scale: number } }) {
      pdf.textLayers.push(options);
    }

    cancel() {}

    render() {
      return Promise.resolve();
    }
  },
  GlobalWorkerOptions: { workerPort: {} },
  getDocument: () => ({
    destroy: () => Promise.resolve(),
    promise: Promise.resolve({
      getPage: () =>
        Promise.resolve({
          getViewport: ({ scale }: { scale: number }) => ({
            height: pdf.size.height * scale,
            scale,
            width: pdf.size.width * scale,
          }),
          streamTextContent: () => new ReadableStream(),
          render: (options: unknown) => {
            pdf.render(options);

            return { cancel: () => undefined, promise: Promise.resolve() };
          },
        }),
      numPages: 10,
    }),
  }),
}));

const { default: PdfViewer } = await import('../../../../packages/ui/src/chat/panel/viewers/pdf');

type Watch = { callback: IntersectionObserverCallback; target?: Element };

let watches: Watch[] = [];

let resizes: { callback: ResizeObserverCallback; target?: Element }[] = [];

function resize(page: number, width: number) {
  const target = screen.getByLabelText(`Page ${page}`);

  Object.defineProperty(target, 'clientWidth', { configurable: true, value: width });

  for (const watch of resizes.filter((item) => item.target === target)) {
    act(() => watch.callback([], {} as ResizeObserver));
  }
}

function canvasOf(page: number) {
  return screen.getByLabelText(`Page ${page}`).querySelector('canvas')!;
}

function scrollTo(page: number, near = true) {
  const canvas = screen.getByLabelText(`Page ${page}`);
  const watch = watches.find(({ target }) => target === canvas)!;

  act(() =>
    watch.callback(
      [{ isIntersecting: near, target: canvas } as unknown as IntersectionObserverEntry],
      {} as IntersectionObserver,
    ),
  );
}

const file = {
  blob: new Blob(['%PDF-1.7']),
  mediaType: 'application/pdf',
  name: 'report.pdf',
  url: 'blob:report',
};

describe('PDF viewer', () => {
  beforeEach(() => {
    watches = [];
    resizes = [];
    pdf.render.mockClear();
    pdf.textLayers = [];
    pdf.size = { height: 792, width: 612 };

    vi.stubGlobal(
      'IntersectionObserver',
      class {
        watch: Watch;

        constructor(callback: IntersectionObserverCallback) {
          this.watch = { callback };
          watches.push(this.watch);
        }

        disconnect() {
          watches = watches.filter((watch) => watch !== this.watch);
        }

        observe(target: Element) {
          this.watch.target = target;
        }
      },
    );

    vi.stubGlobal(
      'ResizeObserver',
      class {
        watch: { callback: ResizeObserverCallback; target?: Element };

        constructor(callback: ResizeObserverCallback) {
          this.watch = { callback };
          resizes.push(this.watch);
        }

        disconnect() {
          resizes = resizes.filter((watch) => watch !== this.watch);
        }

        observe(target: Element) {
          this.watch.target = target;
        }
      },
    );
  });

  afterEach(() => vi.unstubAllGlobals());

  it('renders a page only once it scrolls near the view, and frees it when it leaves', async () => {
    render(<PdfViewer caps={{ pages: 50 }} file={file} />);

    await screen.findByLabelText('Page 10');
    await act(() => Promise.resolve());

    expect(pdf.render).not.toHaveBeenCalled();

    scrollTo(2);

    await waitFor(() => expect(pdf.render).toHaveBeenCalledTimes(1));

    const canvas = canvasOf(2);

    expect(canvas.width).toBeGreaterThan(0);

    scrollTo(2, false);

    expect(canvas.width).toBe(0);
  });

  it('keeps a canvas within 16.7M pixels and 32,767 px a side', async () => {
    pdf.size = { height: 20_000, width: 400 };

    render(<PdfViewer caps={{}} file={file} />);

    await screen.findByLabelText('Page 1');
    scrollTo(1);

    await waitFor(() => expect(pdf.render).toHaveBeenCalled());

    const canvas = canvasOf(1);

    expect(canvas.width * canvas.height).toBeLessThanOrEqual(1 << 24);
    expect(Math.max(canvas.width, canvas.height)).toBeLessThanOrEqual(32_767);
  });

  it('lays selectable text over a page it renders', async () => {
    render(<PdfViewer caps={{}} file={file} />);

    await screen.findByLabelText('Page 1');
    resize(1, 480);
    scrollTo(1);

    await waitFor(() => expect(pdf.textLayers).toHaveLength(1));

    const layer = pdf.textLayers[0];

    expect(screen.getByLabelText('Page 1').contains(layer.container)).toBe(true);
    expect(layer.container.className).toBe('textLayer');
    expect(layer.viewport.scale).toBeCloseTo(480 / 612);
  });

  it('renders a page again, sharper, when the panel gets wider', async () => {
    render(<PdfViewer caps={{}} file={file} />);

    await screen.findByLabelText('Page 1');
    resize(1, 480);
    scrollTo(1);

    await waitFor(() => expect(pdf.render).toHaveBeenCalledTimes(1));

    const narrow = canvasOf(1).width;

    resize(1, 1200);

    await waitFor(() => expect(pdf.render).toHaveBeenCalledTimes(2));

    expect(canvasOf(1).width).toBeGreaterThan(narrow * 2);
  });
});
