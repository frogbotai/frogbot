'use client';

import {
  getDocument,
  GlobalWorkerOptions,
  type PDFDocumentProxy,
  type PDFPageProxy,
} from 'pdfjs-dist';
import { type RefObject, useEffect, useRef, useState } from 'react';

import type { FileViewerProps } from '../file-viewers.js';
import { formatCount, ViewerNotice } from './notice.js';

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

function PdfPage({ document, number }: { document: PDFDocumentProxy; number: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const near = useNear(ref);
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
    const canvas = ref.current;

    if (!canvas || !page || !near) return;

    const base = page.getViewport({ scale: 1 });
    const width = canvas.parentElement?.clientWidth || 800;
    const wanted = (width / base.width) * (window.devicePixelRatio || 1);
    const fit = Math.sqrt(MAX_CANVAS_PIXELS / (base.width * base.height));
    const side = MAX_CANVAS_SIDE / Math.max(base.width, base.height);
    const viewport = page.getViewport({ scale: Math.min(wanted, fit, side) });

    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);

    const task = page.render({ canvas, viewport });

    task.promise.catch(() => undefined);

    return () => {
      task.cancel();
      canvas.width = 0;
      canvas.height = 0;
    };
  }, [near, page]);

  const base = page?.getViewport({ scale: 1 });

  return (
    <canvas
      aria-label={`Page ${number}`}
      className="fb-file-view__page"
      ref={ref}
      style={base ? { aspectRatio: `${base.width} / ${base.height}` } : undefined}
    />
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

        task = getDocument({ data: new Uint8Array(data), isEvalSupported: false });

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

  if (!current?.document) return null;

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
