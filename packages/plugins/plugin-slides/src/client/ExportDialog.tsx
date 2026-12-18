'use client';

import { useEffect, useState } from 'react';

import {
  exportDeckToHtml,
  exportDeckToPdf,
  exportDeckToPptx,
  type ExportResult,
  exportSlideToPng,
} from '../export.js';
import type { SlidesDeck } from '../schema.js';

export type ExportFormat = 'pptx-current' | 'pptx-basic' | 'pdf' | 'html' | 'png';

export type ExportDialogProps = {
  deck: SlidesDeck;
  title: string | null;
  currentSlideIndex: number;
  streaming: boolean;
  onClose: () => void;
};

/** Modal export dialog for PowerPoint (current/basic fonts), PDF, standalone HTML, and PNG. */
export function ExportDialog({
  deck,
  title,
  currentSlideIndex,
  streaming,
  onClose,
}: ExportDialogProps) {
  const [format, setFormat] = useState<ExportFormat>('pptx-current');
  const [includeNotes, setIncludeNotes] = useState(true);
  const [useRange, setUseRange] = useState(false);
  const [slideRange, setSlideRange] = useState('');
  const [exporting, setExporting] = useState(false);
  const [result, setResult] = useState<ExportResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    };

    window.addEventListener('keydown', onKey, true);

    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  const skippedCount = deck.slides.filter((s) => s.skipped).length;

  const runExport = async () => {
    setExporting(true);
    setError(null);
    setResult(null);

    try {
      const opts = {
        title,
        includeNotes,
        slideRange: useRange ? slideRange : undefined,
      };

      let out: ExportResult;

      if (format === 'pptx-current') {
        out = await exportDeckToPptx(deck, { ...opts, fontMode: 'current' });
      } else if (format === 'pptx-basic') {
        out = await exportDeckToPptx(deck, { ...opts, fontMode: 'basic' });
      } else if (format === 'pdf') {
        out = exportDeckToPdf(deck, opts);
      } else if (format === 'html') {
        out = exportDeckToHtml(deck, opts);
      } else {
        out = await exportSlideToPng(deck, currentSlideIndex, title);
      }

      setResult(out);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div
      aria-label="Export presentation"
      aria-modal="true"
      className="fb-slides-modal-backdrop"
      role="dialog"
    >
      <div className="fb-slides-modal">
        <div className="fb-slides-modal__header">
          <h3>Export presentation</h3>
          <button
            aria-label="Close export dialog"
            className="fb-slides-icon-btn fb-slide-up-1"
            onClick={onClose}
            type="button"
          >
            ×
          </button>
        </div>

        <div className="fb-slides-modal__body">
          {streaming ? (
            <p className="fb-slides-modal__notice" role="status">
              Agent is still adding slides ({deck.slides.length} so far). You can wait or download
              anyway.
            </p>
          ) : null}

          <fieldset className="fb-slides-export-formats">
            <legend>Format</legend>
            <label className={format === 'pptx-current' ? 'is-selected' : ''}>
              <input
                checked={format === 'pptx-current'}
                name="export-format"
                onChange={() => setFormat('pptx-current')}
                type="radio"
              />
              <span>
                <strong>PowerPoint — current fonts (.pptx)</strong>
                <small>Editable slides keeping your deck&apos;s font families</small>
              </span>
            </label>

            <label className={format === 'pptx-basic' ? 'is-selected' : ''}>
              <input
                checked={format === 'pptx-basic'}
                name="export-format"
                onChange={() => setFormat('pptx-basic')}
                type="radio"
              />
              <span>
                <strong>PowerPoint — basic fonts (.pptx)</strong>
                <small>Basic fonts work on any computer (Arial / Georgia)</small>
              </span>
            </label>

            <label className={format === 'pdf' ? 'is-selected' : ''}>
              <input
                checked={format === 'pdf'}
                name="export-format"
                onChange={() => setFormat('pdf')}
                type="radio"
              />
              <span>
                <strong>PDF (.pdf)</strong>
                <small>Print-ready exact {deck.size ?? '16:9'} pages</small>
              </span>
            </label>

            <label className={format === 'html' ? 'is-selected' : ''}>
              <input
                checked={format === 'html'}
                name="export-format"
                onChange={() => setFormat('html')}
                type="radio"
              />
              <span>
                <strong>Web page (.html)</strong>
                <small>Self-contained interactive deck with keyboard presenter &amp; notes</small>
              </span>
            </label>

            <label className={format === 'png' ? 'is-selected' : ''}>
              <input
                checked={format === 'png'}
                name="export-format"
                onChange={() => setFormat('png')}
                type="radio"
              />
              <span>
                <strong>Current slide as an image (.png)</strong>
                <small>
                  Slide {currentSlideIndex + 1} at {deck.size === '4:3' ? '1440×1080' : '1920×1080'}{' '}
                  px
                </small>
              </span>
            </label>
          </fieldset>

          {format !== 'png' ? (
            <div className="fb-slides-export-opts">
              <label className="fb-slides-checkbox">
                <input
                  checked={includeNotes}
                  onChange={(e) => setIncludeNotes(e.target.checked)}
                  type="checkbox"
                />
                <span>Include speaker notes</span>
              </label>

              <label className="fb-slides-checkbox">
                <input
                  checked={useRange}
                  onChange={(e) => setUseRange(e.target.checked)}
                  type="checkbox"
                />
                <span>Only some slides</span>
              </label>

              {useRange ? (
                <input
                  className="fb-slides-range-input"
                  onChange={(e) => setSlideRange(e.target.value)}
                  placeholder={`e.g. 1-3, 5 (1–${deck.slides.length})`}
                  type="text"
                  value={slideRange}
                />
              ) : null}

              {skippedCount > 0 ? (
                <p className="fb-slides-prop-hint">
                  {skippedCount} skipped {skippedCount === 1 ? 'slide is' : 'slides are'} left out
                  of export.
                </p>
              ) : null}
            </div>
          ) : null}

          {error ? (
            <p className="fb-slides-modal__error" role="alert">
              {error}
            </p>
          ) : null}

          {result ? (
            <div className="fb-slides-modal__result" role="status">
              <p>
                Exported <strong>{result.filename}</strong> ({result.slideCount}{' '}
                {result.slideCount === 1 ? 'slide' : 'slides'}).
              </p>
              {result.warnings.length > 0 ? (
                <ul className="fb-slides-modal__warnings">
                  {result.warnings.map((warning) => (
                    <li key={warning}>{warning}</li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="fb-slides-modal__footer">
          <button className="fb-slide-up-1" onClick={onClose} type="button">
            Close
          </button>
          <button
            className="is-primary fb-slide-up-1"
            disabled={exporting || deck.slides.length === 0}
            onClick={() => void runExport()}
            type="button"
          >
            {exporting ? 'Exporting…' : streaming ? 'Download anyway' : 'Export'}
          </button>
        </div>
      </div>
    </div>
  );
}
