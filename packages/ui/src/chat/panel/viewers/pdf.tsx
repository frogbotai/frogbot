'use client';

import {
  getDocument,
  GlobalWorkerOptions,
  type PDFDocumentProxy,
  type PDFPageProxy,
  TextLayer,
} from 'pdfjs-dist';
import { type RefObject, useEffect, useRef, useState } from 'react';

import type { FileViewerProps } from '../file-viewers.js';
import { formatCount, ViewerLoading, ViewerNotice } from './notice.js';

function startWorker() {
  if (GlobalWorkerOptions.workerPort) return;

  GlobalWorkerOptions.workerPort = new Worker(
    new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url),
    { type: 'module' },
  );
}

const MAX_CANVAS_PIXELS = 1 << 24;
const MAX_CANVAS_SIDE = 32_767;

function useNear(ref: RefObject<Element | null>) {
  const [near, setNear] = useState(false);

  useEffect(() => {
    const element = ref.current;

    if (!element) return;

    const observer = new IntersectionObserver(
      ([entry]) => setNear(Boolean(entry?.isIntersecting)),
      { rootMargin: '100% 0px' },
    );

    observer.observe(element);

    return () => observer.disconnect();
  }, [ref]);

  return near;
}

function useWidth(ref: RefObject<HTMLElement | null>) {
  const [width, setWidth] = useState(0);

  useEffect(() => {
    const element = ref.current;

    if (!element) return;

    const measure = () => setWidth(Math.round((element.clientWidth || 800) / 16) * 16);
    const observer = new ResizeObserver(measure);

    measure();
    observer.observe(element);

    return () => observer.disconnect();
  }, [ref]);

  return width;
}

function PdfPage({ document, number }: { document: PDFDocumentProxy; number: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const near = useNear(ref);
  const width = useWidth(ref);
  const [page, setPage] = useState<PDFPageProxy>();

  useEffect(() => {
    let active = true;

    void document.getPage(number).then((loaded) => {
      if (active) setPage(loaded);
    });

    return () => {
      active = false;
    };
  }, [document, number]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const layer = textRef.current;

    if (!canvas || !layer || !page || !near || !width) return;

    const base = page.getViewport({ scale: 1 });
    const css = page.getViewport({ scale: width / base.width });
    const wanted = css.scale * (window.devicePixelRatio || 1);
    const fit = Math.sqrt(MAX_CANVAS_PIXELS / (base.width * base.height));
    const side = MAX_CANVAS_SIDE / Math.max(base.width, base.height);
    const viewport = page.getViewport({ scale: Math.min(wanted, fit, side) });

    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);

    const task = page.render({ canvas, viewport });

    task.promise.catch(() => undefined);

    layer.replaceChildren();
    layer.style.setProperty('--total-scale-factor', String(css.scale));

    const text = new TextLayer({
      container: layer,
      textContentSource: page.streamTextContent(),
      viewport: css,
    });

    text.render().catch(() => undefined);

    return () => {
      task.cancel();
      text.cancel();
      canvas.width = 0;
      canvas.height = 0;
    };
  }, [near, page, width]);

  const base = page?.getViewport({ scale: 1 });

  return (
    <div
      aria-label={`Page ${number}`}
      className="fb-file-view__page"
      ref={ref}
      role="group"
      style={base ? { aspectRatio: `${base.width} / ${base.height}` } : undefined}
    >
      <canvas aria-hidden ref={canvasRef} />
      <div className="textLayer" ref={textRef} />
    </div>
  );
}

export default function PdfViewer({ caps, file }: FileViewerProps) {
  const [state, setState] = useState<{ blob: Blob; document?: PDFDocumentProxy; failed?: true }>();

  useEffect(() => {
    let active = true;
    let task: ReturnType<typeof getDocument> | undefined;

    startWorker();

    void file.blob
      .arrayBuffer()
      .then((data) => {
        if (!active) return undefined;

        task = getDocument({ data: new Uint8Array(data) });

        return task.promise;
      })
      .then((document) => {
        if (active && document) setState({ blob: file.blob, document });
      })
      .catch(() => {
        if (active) setState({ blob: file.blob, failed: true });
      });

    return () => {
      active = false;
      void task?.destroy();
    };
  }, [file.blob]);

  const current = state?.blob === file.blob ? state : undefined;

  if (current?.failed) return <ViewerNotice>This PDF can&apos;t be shown.</ViewerNotice>;

  if (!current?.document) return <ViewerLoading />;

  const total = current.document.numPages;
  const shown = Math.min(total, caps.pages ?? total);

  return (
    <div className="fb-file-view__pages">
      {Array.from({ length: shown }, (_, index) => (
        <PdfPage document={current.document!} key={index} number={index + 1} />
      ))}
      {shown < total ? (
        <ViewerNotice>
          Showing the first {formatCount(shown)} of {formatCount(total)} pages. Download the file to
          read the rest.
        </ViewerNotice>
      ) : null}
    </div>
  );
}
