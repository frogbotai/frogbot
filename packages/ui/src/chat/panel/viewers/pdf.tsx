'use client';

import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy } from 'pdfjs-dist';
import { useEffect, useRef, useState } from 'react';

import type { FileViewerProps } from '../file-viewers.js';
import { formatCount, ViewerNotice } from './notice.js';

function startWorker() {
  if (GlobalWorkerOptions.workerPort) return;

  GlobalWorkerOptions.workerPort = new Worker(
    new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url),
    { type: 'module' },
  );
}

function PdfPage({ document, number }: { document: PDFDocumentProxy; number: number }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let cancel: (() => void) | undefined;
    let active = true;

    void document.getPage(number).then((page) => {
      const canvas = ref.current;

      if (!active || !canvas) return;

      const ratio = window.devicePixelRatio || 1;
      const width = canvas.parentElement?.clientWidth || 800;
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: (width / base.width) * ratio });

      canvas.width = viewport.width;
      canvas.height = viewport.height;
      canvas.style.aspectRatio = `${base.width} / ${base.height}`;

      const task = page.render({ canvas, viewport });

      cancel = () => task.cancel();
      task.promise.catch(() => undefined);
    });

    return () => {
      active = false;
      cancel?.();
    };
  }, [document, number]);

  return <canvas aria-label={`Page ${number}`} className="fb-file-view__page" ref={ref} />;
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
