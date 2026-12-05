'use client';

import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy } from 'pdfjs-dist';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { Button } from '../../../components/button.js';
import MinusIcon from '../../../icons/icons/MinusIcon.js';
import PlusSignIcon from '../../../icons/icons/PlusSignIcon.js';
import type { FileViewerProps, PanelFile } from '../file-viewers.js';
import {
  formatCount,
  ViewerDownload,
  ViewerLoading,
  ViewerNotice,
  ViewerTooLarge,
} from './notice.js';
import { PdfPage } from './pdf-page.js';
import {
  clampZoom,
  destinationPage,
  DrawnPages,
  MAX_ZOOM,
  MIN_ZOOM,
  padding,
  pageAt,
  PDF_DRAWN_PAGES,
  PDF_NEAR_MARGIN,
  type Size,
  stepZoom,
  type Watch,
} from './pdf-pages.js';

function startWorker() {
  if (GlobalWorkerOptions.workerPort) return;

  GlobalWorkerOptions.workerPort = new Worker(
    new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url),
    { type: 'module' },
  );
}

function useDocument(blob: Blob) {
  const [state, setState] = useState<{
    blob: Blob;
    failed?: true;
    pdf?: PDFDocumentProxy;
    size?: Size;
  }>();

  useEffect(() => {
    let active = true;
    let task: ReturnType<typeof getDocument> | undefined;

    startWorker();

    void blob
      .arrayBuffer()
      .then((data) => {
        if (!active) return undefined;

        task = getDocument({ data: new Uint8Array(data) });

        return task.promise;
      })
      .then(async (pdf) => {
        if (!pdf) return;

        const { height, width } = (await pdf.getPage(1)).getViewport({ scale: 1 });

        if (active) setState({ blob, pdf, size: { height, width } });
      })
      .catch(() => {
        if (active) setState({ blob, failed: true });
      });

    return () => {
      active = false;
      void task?.destroy();
    };
  }, [blob]);

  return state?.blob === blob ? state : undefined;
}

function useNearWatch(root: HTMLElement | null) {
  const [watch, setWatch] = useState<Watch>();

  useEffect(() => {
    if (!root) return;

    const listeners = new Map<Element, (near: boolean) => void>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) listeners.get(entry.target)?.(entry.isIntersecting);
      },
      { root, rootMargin: PDF_NEAR_MARGIN },
    );

    setWatch(() => (element: Element, onNear: (near: boolean) => void) => {
      listeners.set(element, onNear);
      observer.observe(element);

      return () => {
        listeners.delete(element);
        observer.unobserve(element);
      };
    });

    return () => {
      observer.disconnect();
      setWatch(undefined);
    };
  }, [root]);

  return watch;
}

function useFitWidth(root: HTMLElement | null) {
  const [width, setWidth] = useState(0);

  useEffect(() => {
    if (!root) return;

    const measure = () =>
      setWidth(Math.max(0, (root.clientWidth || 800) - padding(root, 'inline')));

    const observer = new ResizeObserver(measure);

    measure();
    observer.observe(root);

    return () => observer.disconnect();
  }, [root]);

  return width;
}

function PdfToolbar({
  current,
  onZoom,
  total,
  zoom,
}: {
  current: number;
  onZoom: (zoom: number) => void;
  total: number;
  zoom: number;
}) {
  return (
    <div aria-label="PDF" className="fb-file-view__toolbar" role="toolbar">
      <span className="fb-file-view__toolbar-status">
        Page {formatCount(current)} / {formatCount(total)}
      </span>
      <div className="fb-file-view__toolbar-group">
        <Button
          aria-label="Zoom out"
          className="fb-file-view__tool"
          disabled={zoom <= MIN_ZOOM}
          onClick={() => onZoom(stepZoom(zoom, -1))}
          size="icon"
          type="button"
          variant="ghost"
        >
          <MinusIcon aria-hidden size={16} />
        </Button>
        <span className="fb-file-view__zoom-level">{Math.round(zoom * 100)}%</span>
        <Button
          aria-label="Zoom in"
          className="fb-file-view__tool"
          disabled={zoom >= MAX_ZOOM}
          onClick={() => onZoom(stepZoom(zoom, 1))}
          size="icon"
          type="button"
          variant="ghost"
        >
          <PlusSignIcon aria-hidden size={16} />
        </Button>
        <Button
          aria-pressed={zoom === 1}
          className="fb-file-view__tool"
          onClick={() => onZoom(1)}
          size="sm"
          type="button"
          variant="ghost"
        >
          Fit width
        </Button>
      </div>
    </div>
  );
}

function PdfDocument({ file, pages }: { file: PanelFile; pages?: number }) {
  const loaded = useDocument(file.blob);
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  const fitWidth = useFitWidth(root);
  const watch = useNearWatch(root);
  const [zoom, setZoom] = useState(1);
  const [current, setCurrent] = useState(1);
  const zoomRef = useRef(zoom);
  const anchor = useRef<number | undefined>(undefined);
  const pdf = loaded?.pdf;
  const drawn = useMemo(() => (pdf ? new DrawnPages(PDF_DRAWN_PAGES) : undefined), [pdf]);

  useEffect(() => {
    zoomRef.current = zoom;
  }, [zoom]);

  useEffect(() => {
    if (!drawn) return;

    drawn.current = current;
    drawn.trim();
  }, [current, drawn]);

  useEffect(() => {
    if (!root) return;

    let frame = 0;
    const update = () => {
      frame = 0;
      setCurrent(pageAt(root));
    };

    const onScroll = () => {
      if (frame) return;
      if (typeof requestAnimationFrame === 'function') frame = requestAnimationFrame(update);
      else update();
    };

    root.addEventListener('scroll', onScroll, { passive: true });

    return () => {
      root.removeEventListener('scroll', onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [root]);

  const changeZoom = useCallback(
    (next: number) => {
      const value = clampZoom(next);

      if (value === zoomRef.current) return;

      if (root) anchor.current = root.scrollTop / Math.max(1, root.scrollHeight);
      zoomRef.current = value;
      setZoom(value);
    },
    [root],
  );

  useLayoutEffect(() => {
    const fraction = anchor.current;

    if (fraction === undefined || !root) return;

    anchor.current = undefined;
    root.scrollTop = fraction * root.scrollHeight;
    setCurrent(pageAt(root));
  }, [root, zoom]);

  useEffect(() => {
    if (!root) return;

    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;

      event.preventDefault();
      changeZoom(Math.round(zoomRef.current * Math.exp(-event.deltaY / 100) * 100) / 100);
    };

    root.addEventListener('wheel', onWheel, { passive: false });

    return () => root.removeEventListener('wheel', onWheel);
  }, [changeZoom, root]);

  const navigate = useCallback(
    (dest: unknown) => {
      if (!pdf || !root) return;

      void destinationPage(pdf, dest).then((number) => {
        const target = number
          ? root.querySelector<HTMLElement>(`:scope > [data-page="${number}"]`)
          : null;

        if (target) root.scrollTop = target.offsetTop - padding(root, 'block') / 2;
      });
    },
    [pdf, root],
  );

  if (loaded?.failed) {
    return (
      <ViewerNotice action={<ViewerDownload file={file} />}>
        This PDF can&apos;t be shown. Download it to open it.
      </ViewerNotice>
    );
  }

  const size = loaded?.size;

  if (!pdf || !size || !drawn) return <ViewerLoading label="Opening PDF…" />;

  const total = pdf.numPages;
  const shown = Math.min(total, pages ?? total);
  const width = fitWidth * zoom;

  return (
    <div className="fb-file-view--pdf">
      <PdfToolbar
        current={Math.min(current, shown)}
        onZoom={changeZoom}
        total={total}
        zoom={zoom}
      />
      <div className="fb-file-view__pages" ref={setRoot}>
        {Array.from({ length: shown }, (_, index) => (
          <PdfPage
            drawn={drawn}
            fallback={size}
            key={index}
            number={index + 1}
            onNavigate={navigate}
            pdf={pdf}
            watch={watch}
            width={width}
          />
        ))}
        {shown < total ? (
          <ViewerNotice action={<ViewerDownload file={file} />}>
            Showing the first {formatCount(shown)} of {formatCount(total)} pages. Download the file
            to read the rest.
          </ViewerNotice>
        ) : null}
      </div>
    </div>
  );
}

/**
 * A PDF, every page laid out at once and each one loaded, drawn with pdf.js and given selectable
 * text and links only as it nears the view. At most `PDF_DRAWN_PAGES` pages keep a canvas. A file
 * over `caps.bytes` isn't loaded; `caps.pages`, when an app sets it, stops after that many pages.
 */
export default function PdfViewer({ caps, file }: FileViewerProps) {
  if (caps.bytes !== undefined && file.blob.size > caps.bytes) {
    return <ViewerTooLarge file={file} limit={caps.bytes} />;
  }

  return <PdfDocument file={file} pages={caps.pages} />;
}
