import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Annotation = { dest?: unknown; rect: number[]; subtype: string; url?: string };

const pdf = vi.hoisted(() => ({
  annotations: [] as Annotation[],
  getDestination: vi.fn(),
  getPage: vi.fn(),
  getPageIndex: vi.fn(),
  numPages: 10,
  render: vi.fn(),
  size: { height: 792, width: 612 },
  textLayers: [] as { container: HTMLElement; viewport: { scale: number } }[],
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
      getDestination: pdf.getDestination,
      getPage: (number: number) => {
        pdf.getPage(number);

        return Promise.resolve({
          cleanup: () => true,
          getAnnotations: () => Promise.resolve(pdf.annotations),
          getViewport: ({ scale }: { scale: number }) => ({
            convertToViewportPoint: (x: number, y: number) => [
              x * scale,
              (pdf.size.height - y) * scale,
            ],
            height: pdf.size.height * scale,
            scale,
            width: pdf.size.width * scale,
          }),
          streamTextContent: () => new ReadableStream(),
          render: (options: unknown) => {
            pdf.render(options);

            return { cancel: () => undefined, promise: Promise.resolve() };
          },
        });
      },
      getPageIndex: pdf.getPageIndex,
      get numPages() {
        return pdf.numPages;
      },
    }),
  }),
}));

const { default: PdfViewer } = await import('../../../../packages/ui/src/chat/panel/viewers/pdf');
const { clampZoom, DrawnPages, PDF_DRAWN_PAGES, safeLinkHref, stepZoom } =
  await import('../../../../packages/ui/src/chat/panel/viewers/pdf-pages');

let near: { callback: IntersectionObserverCallback; options?: IntersectionObserverInit }[] = [];

let resizes: { callback: ResizeObserverCallback; target?: Element }[] = [];

function scroller() {
  return document.querySelector<HTMLElement>('.fb-file-view__pages')!;
}

function resize(width: number) {
  const target = scroller();

  Object.defineProperty(target, 'clientWidth', { configurable: true, value: width });

  for (const watch of resizes.filter((item) => item.target === target)) {
    act(() => watch.callback([], {} as ResizeObserver));
  }
}

function canvasOf(page: number) {
  return screen.getByLabelText(`Page ${page}`).querySelector('canvas');
}

function scrollTo(page: number, isNear = true) {
  const target = screen.getByLabelText(`Page ${page}`);

  act(() => {
    for (const watch of near) {
      watch.callback(
        [{ isIntersecting: isNear, target } as unknown as IntersectionObserverEntry],
        {} as IntersectionObserver,
      );
    }
  });
}

async function opened(page: number) {
  await screen.findByLabelText(`Page ${page}`);
  await act(() => Promise.resolve());
}

const file = {
  blob: new Blob(['%PDF-1.7']),
  mediaType: 'application/pdf',
  name: 'report.pdf',
  url: 'blob:report',
};

describe('PDF viewer', () => {
  beforeEach(() => {
    near = [];
    resizes = [];
    pdf.annotations = [];
    pdf.getDestination.mockReset();
    pdf.getPage.mockClear();
    pdf.getPageIndex.mockReset();
    pdf.numPages = 10;
    pdf.render.mockClear();
    pdf.textLayers = [];
    pdf.size = { height: 792, width: 612 };

    vi.stubGlobal(
      'IntersectionObserver',
      class {
        watch: (typeof near)[number];

        constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
          this.watch = { callback, options };
          near.push(this.watch);
        }

        disconnect() {
          near = near.filter((watch) => watch !== this.watch);
        }

        observe() {}

        unobserve() {}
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

        unobserve() {}
      },
    );
  });

  afterEach(() => vi.unstubAllGlobals());

  it('lays out every page of a long PDF at once, but loads a page only as it nears the view', async () => {
    pdf.numPages = 500;

    render(<PdfViewer caps={{ bytes: 40 * 1024 * 1024 }} file={file} />);

    await opened(500);

    expect(screen.getByText('Page 1 / 500')).toBeTruthy();
    expect(pdf.getPage.mock.calls).toEqual([[1]]);
    expect(pdf.render).not.toHaveBeenCalled();
    expect(near[0]?.options?.rootMargin).toBe('400px 0px');

    scrollTo(250);

    await waitFor(() => expect(pdf.render).toHaveBeenCalledTimes(1));

    expect(pdf.getPage.mock.calls).toEqual([[1], [250]]);
    expect(canvasOf(250)?.width).toBeGreaterThan(0);
    expect(screen.queryByText(/Showing the first/)).toBeNull();
  });

  it("won't load a PDF over its byte cap, and offers a download", () => {
    const arrayBuffer = vi.fn();
    const big = { ...file, blob: { arrayBuffer, size: 41 * 1024 * 1024 } as unknown as Blob };

    render(<PdfViewer caps={{ bytes: 40 * 1024 * 1024 }} file={big} />);

    expect(
      screen.getByText(
        'This file is 41 MB, which is too large to preview here. The panel previews files up to 40 MB. Download it to open it.',
      ),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Download' })).toBeTruthy();
    expect(arrayBuffer).not.toHaveBeenCalled();
  });

  it(`keeps at most ${PDF_DRAWN_PAGES} canvases, freeing the farthest from the view`, async () => {
    render(<PdfViewer caps={{}} file={file} />);

    await opened(10);

    for (let page = 1; page <= 8; page += 1) {
      scrollTo(page);
      await waitFor(() => expect(pdf.render).toHaveBeenCalledTimes(page));
      await waitFor(() => expect(canvasOf(page)).toBeTruthy());
      if (page < 8) scrollTo(page, false);
    }

    expect(document.querySelectorAll('.fb-file-view__page canvas')).toHaveLength(6);
    expect(canvasOf(1)).toBeNull();
    expect(canvasOf(2)).toBeNull();
    expect(canvasOf(3)).toBeTruthy();

    scrollTo(1);

    await waitFor(() => expect(canvasOf(1)).toBeTruthy());

    expect(document.querySelectorAll('.fb-file-view__page canvas')).toHaveLength(6);
  });

  it('frees pages by distance from those in view', () => {
    const pages = new DrawnPages(2);
    const released: number[] = [];

    pages.hold(1, false, () => released.push(1));
    pages.hold(9, false, () => released.push(9));
    pages.hold(8, true, () => released.push(8));

    expect(released).toEqual([1]);

    pages.hold(2, true, () => released.push(2));

    expect(released).toEqual([1, 9]);
    expect(pages.size).toBe(2);
  });

  it('keeps a canvas within 16.7M pixels and 32,767 px a side', async () => {
    pdf.size = { height: 20_000, width: 400 };

    render(<PdfViewer caps={{}} file={file} />);

    await opened(1);
    scrollTo(1);

    await waitFor(() => expect(canvasOf(1)).toBeTruthy());

    const canvas = canvasOf(1)!;

    expect(canvas.width * canvas.height).toBeLessThanOrEqual(1 << 24);
    expect(Math.max(canvas.width, canvas.height)).toBeLessThanOrEqual(32_767);
  });

  it('lays selectable text over a page it renders', async () => {
    render(<PdfViewer caps={{}} file={file} />);

    await opened(1);
    resize(480);
    scrollTo(1);

    await waitFor(() => expect(pdf.textLayers).toHaveLength(1));

    const layer = pdf.textLayers[0];

    expect(screen.getByLabelText('Page 1').contains(layer.container)).toBe(true);
    expect(layer.container.className).toBe('textLayer');
    expect(layer.viewport.scale).toBeCloseTo(480 / 612);
    expect(screen.getByLabelText('Page 1').style.getPropertyValue('--total-scale-factor')).toBe(
      String(480 / 612),
    );
  });

  it('renders a page again, sharper, when the panel gets wider', async () => {
    render(<PdfViewer caps={{}} file={file} />);

    await opened(1);
    resize(480);
    scrollTo(1);

    await waitFor(() => expect(canvasOf(1)).toBeTruthy());

    const narrow = canvasOf(1)!.width;

    resize(1200);

    await waitFor(() => expect(pdf.render).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(canvasOf(1)!.width).toBeGreaterThan(narrow * 2));

    expect(document.querySelectorAll('.fb-file-view__page canvas')).toHaveLength(1);
  });

  it('zooms between 50% and 400% of the panel width, and fits the width again', async () => {
    render(<PdfViewer caps={{}} file={file} />);

    await opened(1);
    resize(480);
    scrollTo(1);
    await waitFor(() => expect(pdf.render).toHaveBeenCalledTimes(1));

    const page = screen.getByLabelText('Page 1');
    const fit = screen.getByRole('button', { name: 'Fit width' });

    expect(page.style.width).toBe('480px');
    expect(screen.getByText('100%')).toBeTruthy();
    expect(fit.getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));

    expect(screen.getByText('125%')).toBeTruthy();
    expect(page.style.width).toBe('600px');
    expect(fit.getAttribute('aria-pressed')).toBe('false');

    await waitFor(() => expect(pdf.render).toHaveBeenCalledTimes(2));

    for (let step = 0; step < 4; step += 1) {
      fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }));
    }

    expect(screen.getByText('50%')).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Zoom out' }).disabled).toBe(true);

    fireEvent.click(fit);

    expect(screen.getByText('100%')).toBeTruthy();
    expect(page.style.width).toBe('480px');
  });

  it('steps and clamps the zoom', () => {
    expect(stepZoom(1, 1)).toBe(1.25);
    expect(stepZoom(1, -1)).toBe(0.75);
    expect(stepZoom(1.1, 1)).toBe(1.25);
    expect(stepZoom(4, 1)).toBe(4);
    expect(stepZoom(0.5, -1)).toBe(0.5);
    expect(clampZoom(9)).toBe(4);
    expect(clampZoom(0.1)).toBe(0.5);
  });

  it("puts a page's web links over it, and skips links that would run script", async () => {
    pdf.annotations = [
      { rect: [0, 692, 306, 792], subtype: 'Link', url: 'https://frogbot.example/docs' },
      { rect: [0, 0, 100, 100], subtype: 'Link', url: 'javascript:alert(1)' },
      { rect: [0, 0, 100, 100], subtype: 'Widget' },
      { dest: 'chapter-2', rect: [306, 0, 612, 100], subtype: 'Link' },
    ];

    pdf.getDestination.mockResolvedValue([{ gen: 0, num: 41 }, { name: 'XYZ' }]);
    pdf.getPageIndex.mockResolvedValue(4);

    render(<PdfViewer caps={{}} file={file} />);

    await opened(1);
    scrollTo(1);

    const link = await screen.findByRole('link', { name: 'https://frogbot.example/docs' });

    expect(link.getAttribute('href')).toBe('https://frogbot.example/docs');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.style.left).toBe('0%');
    expect(link.style.top).toBe('0%');
    expect(link.style.width).toBe('50%');
    expect(screen.getAllByRole('link')).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: 'Go to the linked page' }));

    await waitFor(() => expect(pdf.getPageIndex).toHaveBeenCalledWith({ gen: 0, num: 41 }));

    expect(pdf.getDestination).toHaveBeenCalledWith('chapter-2');
  });

  it('opens only web and email links', () => {
    expect(safeLinkHref('https://frogbot.example/a')).toBe('https://frogbot.example/a');
    expect(safeLinkHref('http://frogbot.example/')).toBe('http://frogbot.example/');
    expect(safeLinkHref('mailto:help@frogbot.example')).toBe('mailto:help@frogbot.example');
    expect(safeLinkHref('javascript:alert(1)')).toBeUndefined();
    expect(safeLinkHref('data:text/html,hi')).toBeUndefined();
    expect(safeLinkHref('file:///etc/passwd')).toBeUndefined();
    expect(safeLinkHref('not a url')).toBeUndefined();
    expect(safeLinkHref(undefined)).toBeUndefined();
  });

  it("stops at an app's page cap and says so", async () => {
    render(<PdfViewer caps={{ pages: 3 }} file={file} />);

    await opened(3);

    expect(screen.queryByLabelText('Page 4')).toBeNull();
    expect(
      screen.getByText('Showing the first 3 of 10 pages. Download the file to read the rest.'),
    ).toBeTruthy();
    expect(screen.getByText('Page 1 / 10')).toBeTruthy();
  });
});
