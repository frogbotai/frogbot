import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const pdf = vi.hoisted(() => ({
  render: vi.fn(),
  size: { height: 792, width: 612 },
}));

vi.mock('pdfjs-dist', () => ({
  GlobalWorkerOptions: { workerPort: {} },
  getDocument: () => ({
    destroy: () => Promise.resolve(),
    promise: Promise.resolve({
      getPage: () =>
        Promise.resolve({
          getViewport: ({ scale }: { scale: number }) => ({
            height: pdf.size.height * scale,
            width: pdf.size.width * scale,
          }),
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
    pdf.render.mockClear();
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
  });

  afterEach(() => vi.unstubAllGlobals());

  it('renders a page only once it scrolls near the view, and frees it when it leaves', async () => {
    render(<PdfViewer caps={{ pages: 50 }} file={file} />);

    await screen.findByLabelText('Page 10');
    await act(() => Promise.resolve());

    expect(pdf.render).not.toHaveBeenCalled();

    scrollTo(2);

    await waitFor(() => expect(pdf.render).toHaveBeenCalledTimes(1));

    const canvas = screen.getByLabelText<HTMLCanvasElement>('Page 2');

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

    const canvas = screen.getByLabelText<HTMLCanvasElement>('Page 1');

    expect(canvas.width * canvas.height).toBeLessThanOrEqual(1 << 24);
    expect(Math.max(canvas.width, canvas.height)).toBeLessThanOrEqual(32_767);
  });
});
