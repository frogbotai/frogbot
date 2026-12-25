'use client';

import { Dialog, DialogClose, DialogContent, DialogTitle } from '@frogbotai/ui';
import { XIcon } from '@frogbotai/ui/icons';
import { useEffect, useId, useRef, useState } from 'react';

import {
  exportDeckToHtml,
  exportDeckToPdf,
  type ExportResult,
  exportSlideToPng,
  parseSlideRange,
  selectExportSlides,
} from '../export.js';
import { exportDeckToPptx } from '../export-pptx.js';
import { extractSpeakerNotes, isSlideSkipped, type SlidesDeck } from '../schema.js';

type ExportFormat = 'pptx-current' | 'pptx-basic' | 'pdf' | 'html' | 'png';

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
  const [noteSettings, setNoteSettings] = useState<Partial<Record<ExportFormat, boolean>>>({});
  const [useRange, setUseRange] = useState(false);
  const [slideRange, setSlideRange] = useState('');
  const [exporting, setExporting] = useState(false);
  const [result, setResult] = useState<ExportResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const rangeHint = useId();
  const rangeField = useRef<HTMLInputElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const isPdf = format === 'pdf';
  const image = format === 'png';
  const range = useRange && !image ? slideRange.trim() : undefined;
  const currentSlide = deck.slides[currentSlideIndex];
  const imageDisabled = !currentSlide || isSlideSkipped(currentSlide);
  const selected = range === '' ? [] : selectExportSlides(deck, range);
  const hasNotes = selected.some((slide) => extractSpeakerNotes(slide).trim());
  const includeNotes = hasNotes && noteSettings[format] === true;
  const total = deck.slides.length;
  const skippedCount = deck.slides.filter(isSlideSkipped).length;
  const invalidRange =
    range !== undefined && (range === '' || parseSlideRange(range, total).length === 0);

  const noSlides = selected.length === 0;
  const disabled = exporting || (image ? imageDisabled : noSlides);

  useEffect(() => {
    if (useRange) rangeField.current?.scrollIntoView?.({ block: 'nearest' });
  }, [useRange, noSlides, invalidRange]);

  const runExport = async () => {
    if (disabled) return;
    setExporting(true);
    setError(null);
    setResult(null);

    try {
      const opts = {
        title,
        includeNotes,
        slideRange: range,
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
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        aria-describedby={undefined}
        className="fb-slides-modal"
        withCloseButton={false}
        onOpenAutoFocus={(event) => {
          returnFocus.current =
            document.activeElement instanceof HTMLElement ? document.activeElement : null;

          const target = event.currentTarget;
          if (!(target instanceof HTMLElement)) return;
          const radio = target.querySelector<HTMLInputElement>('input:checked');
          if (radio) {
            event.preventDefault();
            radio.focus();
          }
        }}
        onCloseAutoFocus={(event) => {
          if (!returnFocus.current?.isConnected) return;
          event.preventDefault();
          returnFocus.current.focus();
        }}
      >
        <div className="fb-slides-modal__header">
          <DialogTitle>Export presentation</DialogTitle>
          <DialogClose
            aria-label="Close export dialog"
            className="fb-slides-icon-btn fb-slide-up-1"
          >
            <XIcon size={16} aria-hidden />
          </DialogClose>
        </div>

        <div
          className="fb-slides-modal__body"
          onChange={() => {
            setResult(null);
            setError(null);
          }}
        >
          {streaming ? (
            <p className="fb-slides-modal__notice" role="status">
              Agent is still adding slides ({deck.slides.length} so far). You can wait or download
              anyway.
            </p>
          ) : null}

          <fieldset className="fb-slides-export-formats" disabled={exporting}>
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
                <small>Editable slides using the fonts in this deck</small>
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
                <small>Use Arial and Georgia for wider compatibility</small>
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
                <small>Print or save {deck.size ?? '16:9'} pages from your browser</small>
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
                <small>Interactive slides with keyboard navigation</small>
              </span>
            </label>

            <label className={format === 'png' ? 'is-selected' : ''}>
              <input
                checked={format === 'png'}
                disabled={imageDisabled}
                name="export-format"
                onChange={() => setFormat('png')}
                type="radio"
              />
              <span>
                <strong>Current slide as an image (.png)</strong>
                <small>
                  {imageDisabled ? (
                    'Unskip the current slide to export its image.'
                  ) : (
                    <>
                      Slide {currentSlideIndex + 1} at{' '}
                      {deck.size === '4:3' ? '1440 × 1080' : '1920 × 1080'} px
                    </>
                  )}
                </small>
              </span>
            </label>
          </fieldset>

          {format !== 'png' ? (
            <div className="fb-slides-export-opts">
              <label
                className="fb-slides-checkbox"
                title={hasNotes ? undefined : 'No speaker notes in the selected slides.'}
              >
                <input
                  checked={includeNotes}
                  disabled={!hasNotes || exporting}
                  onChange={(e) => setNoteSettings({ ...noteSettings, [format]: e.target.checked })}
                  type="checkbox"
                />
                <span>Include speaker notes{isPdf ? ' on separate pages' : ''}</span>
              </label>

              <label className="fb-slides-checkbox">
                <input
                  checked={useRange}
                  disabled={exporting}
                  onChange={(e) => setUseRange(e.target.checked)}
                  type="checkbox"
                />
                <span>Only some slides</span>
              </label>

              {useRange ? (
                <input
                  aria-label="Slide range"
                  ref={rangeField}
                  aria-invalid={noSlides && range !== ''}
                  aria-describedby={noSlides ? rangeHint : undefined}
                  className="fb-slides-range-input"
                  disabled={exporting}
                  onChange={(e) => setSlideRange(e.target.value)}
                  placeholder={total >= 5 ? '1–3, 5' : `1–${total}`}
                  type="text"
                  value={slideRange}
                />
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="fb-slides-modal__footer">
          {!image && !error && !result && (
            <>
              {noSlides ? (
                <p
                  className={range === '' ? 'fb-slides-prop-hint' : 'fb-slides-modal__error'}
                  id={rangeHint}
                  role="status"
                >
                  {skippedCount === total
                    ? 'Unskip a slide to export the presentation.'
                    : invalidRange
                      ? `Use numbers from 1 to ${total}, separated by commas or dashes.`
                      : 'Every slide in this range is skipped. Choose a different range.'}
                </p>
              ) : skippedCount > 0 || useRange ? (
                <p className="fb-slides-prop-hint" role="status">
                  {selected.length} of {total} slides selected.
                  {skippedCount > 0 ? ' Skipped slides are excluded.' : ''}
                </p>
              ) : null}
            </>
          )}

          {error ? (
            <p className="fb-slides-modal__error" role="alert">
              {error}
            </p>
          ) : null}

          {result ? (
            <div className="fb-slides-modal__result" role="status">
              <p>
                {isPdf ? (
                  'Print view opened. Choose Save as PDF in your browser.'
                ) : (
                  <>
                    Exported <strong>{result.filename}</strong> ({result.slideCount}{' '}
                    {result.slideCount === 1 ? 'slide' : 'slides'}).
                  </>
                )}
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

          <button className="fb-slide-up-1" onClick={onClose} type="button">
            Close
          </button>
          <button
            className="is-primary fb-slide-up-1"
            disabled={disabled}
            onClick={() => void runExport()}
            type="button"
          >
            {exporting
              ? 'Exporting…'
              : isPdf
                ? 'Print or save PDF'
                : streaming
                  ? 'Download anyway'
                  : 'Export'}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
