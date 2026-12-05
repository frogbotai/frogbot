'use client';

import { type PDFDocumentProxy, type PDFPageProxy, TextLayer } from 'pdfjs-dist';
import { type CSSProperties, useEffect, useMemo, useRef, useState } from 'react';

import {
  DRAW_STEP,
  type DrawnPages,
  freeCanvas,
  MAX_CANVAS_PIXELS,
  MAX_CANVAS_SIDE,
  pageLinks,
  type PdfLink,
  type Size,
  type Watch,
} from './pdf-pages.js';

export type PdfPageProps = {
  drawn: DrawnPages;
  fallback: Size;
  number: number;
  onNavigate: (dest: unknown) => void;
  pdf: PDFDocumentProxy;
  watch: Watch | undefined;
  width: number;
};

/** One page: laid out at once, loaded, drawn and given text and links only near the view. */
export function PdfPage({ drawn, fallback, number, onNavigate, pdf, watch, width }: PdfPageProps) {
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  const holderRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const nearRef = useRef(false);
  const [near, setNear] = useState(false);
  const [live, setLive] = useState(false);
  const [painted, setPainted] = useState(false);
  const [page, setPage] = useState<PDFPageProxy>();
  const [links, setLinks] = useState<PdfLink[]>([]);

  useEffect(() => {
    if (!element || !watch) return;

    return watch(element, setNear);
  }, [element, watch]);

  useEffect(() => {
    nearRef.current = near;
    drawn.setNear(number, near);
    if (near) setLive(true);
  }, [drawn, near, number]);

  useEffect(() => () => drawn.drop(number), [drawn, number]);

  useEffect(() => {
    if (!live || page) return;

    let active = true;

    pdf.getPage(number).then(
      (loaded) => {
        if (active) setPage(loaded);
      },
      () => undefined,
    );

    return () => {
      active = false;
    };
  }, [live, number, page, pdf]);

  useEffect(() => {
    if (!page) return;

    let active = true;

    pageLinks(page).then(
      (found) => {
        if (active) setLinks(found);
      },
      () => undefined,
    );

    return () => {
      active = false;
    };
  }, [page]);

  const size = useMemo(() => {
    if (!page) return fallback;

    const { height, width: pageWidth } = page.getViewport({ scale: 1 });

    return { height, width: pageWidth };
  }, [fallback, page]);

  const drawWidth = Math.ceil(width / DRAW_STEP) * DRAW_STEP;

  useEffect(() => {
    const holder = holderRef.current;
    const layer = textRef.current;

    if (!live || !page || !holder || !layer || !drawWidth) return;

    const unscaled = page.getViewport({ scale: 1 });
    const cssScale = drawWidth / unscaled.width;
    const css = page.getViewport({ scale: cssScale });
    const fit = Math.sqrt(MAX_CANVAS_PIXELS / (unscaled.width * unscaled.height));
    const side = MAX_CANVAS_SIDE / Math.max(unscaled.width, unscaled.height);
    const viewport = page.getViewport({
      scale: Math.min(cssScale * (window.devicePixelRatio || 1), fit, side),
    });

    const canvas = window.document.createElement('canvas');
    let done = false;

    canvas.setAttribute('aria-hidden', 'true');
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);

    const task = page.render({ canvas, viewport });

    task.promise.then(
      () => {
        done = true;
        holder.querySelectorAll('canvas').forEach(freeCanvas);
        holder.replaceChildren(canvas);
        setPainted(true);
      },
      () => undefined,
    );

    layer.replaceChildren();

    const text = new TextLayer({
      container: layer,
      textContentSource: page.streamTextContent(),
      viewport: css,
    });

    text.render().catch(() => undefined);
    drawn.hold(number, nearRef.current, () => setLive(false));

    return () => {
      task.cancel();
      text.cancel();
      if (!done) freeCanvas(canvas);
    };
  }, [drawWidth, drawn, live, number, page]);

  useEffect(() => {
    if (live) return;

    const holder = holderRef.current;

    holder?.querySelectorAll('canvas').forEach(freeCanvas);
    holder?.replaceChildren();
    textRef.current?.replaceChildren();
    setPainted(false);
    page?.cleanup();
  }, [live, page]);

  useEffect(() => {
    const holder = holderRef.current;

    return () => holder?.querySelectorAll('canvas').forEach(freeCanvas);
  }, []);

  const style = {
    '--total-scale-factor': String((width || drawWidth) / size.width),
    aspectRatio: `${size.width} / ${size.height}`,
    width: width ? `${width}px` : undefined,
  } as CSSProperties;

  return (
    <div
      aria-label={`Page ${number}`}
      className="fb-file-view__page"
      data-page={number}
      data-painted={painted ? '' : undefined}
      ref={setElement}
      role="group"
      style={style}
    >
      <div className="fb-file-view__canvas" ref={holderRef} />
      <div className="textLayer" ref={textRef} />
      {live && links.length > 0 ? (
        <div className="fb-file-view__links">
          {links.map((link, index) => {
            const box = {
              height: `${link.box.height}%`,
              left: `${link.box.left}%`,
              top: `${link.box.top}%`,
              width: `${link.box.width}%`,
            };

            return link.href ? (
              <a
                aria-label={link.href}
                className="fb-file-view__link"
                href={link.href}
                key={index}
                rel="noopener noreferrer"
                style={box}
                target="_blank"
                title={link.href}
              />
            ) : (
              <button
                aria-label="Go to the linked page"
                className="fb-file-view__link fb-slide-none"
                key={index}
                onClick={() => onNavigate(link.dest)}
                style={box}
                type="button"
              />
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
