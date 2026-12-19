'use client';

import { Dialog, DialogContent, DialogTitle } from '@frogbotai/ui';
import {
  BookOpenIcon,
  ChangeScreenModeIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  MaximizeIcon,
  MessageSquareTextIcon,
  XIcon,
} from '@frogbotai/ui/icons';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import {
  extractSlideTitle,
  extractSpeakerNotes,
  isSlideSkipped,
  resolveSlideTransition,
  type SlidesDeck,
} from '../schema.js';
import { SlideCanvas } from './SlideCanvas.js';
import { openSpeakerNotesPopup, updateSpeakerNotesPopup } from './speaker-notes-window.js';

function countSlideSteps(html: string): number {
  if (typeof DOMParser === 'undefined') return 0;

  const doc = new DOMParser().parseFromString(html, 'text/html');

  return doc.querySelectorAll('.fragment, [data-build-in]').length;
}

function formatElapsed(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;

  return `${m}:${String(s).padStart(2, '0')}`;
}

export type PresentModeProps = {
  deck: SlidesDeck;
  initialSlideId?: string;
  onExit: () => void;
};

/** Fullscreen presentation player with fragments, transitions, Wake Lock, blank screens, and Speaker Notes popup. */
export function PresentMode({ deck, initialSlideId, onExit }: PresentModeProps) {
  const activeSlides = useMemo(
    () => deck.slides.filter((slide) => !isSlideSkipped(slide)),
    [deck.slides],
  );

  const hasNotes = useMemo(
    () => activeSlides.some((slide) => extractSpeakerNotes(slide).trim()),
    [activeSlides],
  );

  const [position, setIndex] = useState(() =>
    Math.max(
      0,
      activeSlides.findIndex((slide) => slide.id === initialSlideId),
    ),
  );

  const index = Math.max(0, Math.min(position, activeSlides.length - 1));
  const [step, setStep] = useState(0);
  const [ended, setEnded] = useState(false);
  const [blank, setBlank] = useState<'none' | 'black' | 'white'>('none');
  const [transitionClass, setTransitionClass] = useState<string>('');
  const [inlineNotesOpen, setInlineNotesOpen] = useState(false);
  const [popupBlockedNotice, setPopupBlockedNotice] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [timerPaused, setTimerPaused] = useState(false);

  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  const notesWinRef = useRef<Window | null>(null);
  const digitBufferRef = useRef({ value: '', time: 0 });

  const currentSlide = activeSlides[index];
  const nextSlide = activeSlides[index + 1];
  const totalSteps = useMemo(
    () => (currentSlide ? countSlideSteps(currentSlide.html) : 0),
    [currentSlide],
  );

  const currentNotes = useMemo(
    () => (currentSlide ? extractSpeakerNotes(currentSlide) : ''),
    [currentSlide],
  );

  useEffect(() => {
    if (timerPaused) return;

    const interval = setInterval(() => {
      setElapsedSeconds((s) => s + 1);
    }, 1000);

    return () => clearInterval(interval);
  }, [timerPaused]);

  useEffect(() => {
    const lock = navigator.wakeLock?.request('screen').catch(() => undefined);

    return () => {
      void lock?.then((sentinel) => sentinel?.release()).catch(() => undefined);
    };
  }, []);

  useEffect(() => {
    if (!root) return;
    const onFs = () => setIsFullscreen(document.fullscreenElement === root);
    document.addEventListener('fullscreenchange', onFs);
    let timer: ReturnType<typeof setTimeout>;
    const reveal = () => {
      clearTimeout(timer);
      delete root.dataset.idle;

      timer = setTimeout(() => {
        root.dataset.idle = '';
      }, 2500);
    };

    reveal();
    root.addEventListener('pointermove', reveal);
    root.addEventListener('pointerdown', reveal);

    return () => {
      clearTimeout(timer);
      root.removeEventListener('pointermove', reveal);
      root.removeEventListener('pointerdown', reveal);
      document.removeEventListener('fullscreenchange', onFs);
      notesWinRef.current?.close();
      if (document.fullscreenElement === root) {
        void document.exitFullscreen().catch(() => undefined);
      }
    };
  }, [root]);

  const stepForward = useCallback(() => {
    if (blank !== 'none') {
      setBlank('none');

      return;
    }

    if (ended || !currentSlide) {
      onExit();

      return;
    }

    if (step < totalSteps) {
      setStep((s) => s + 1);

      return;
    }

    if (index < activeSlides.length - 1) {
      const transition = resolveSlideTransition(currentSlide);
      setTransitionClass(transition === 'none' ? '' : `is-transition-${transition}`);
      setIndex(index + 1);
      setStep(0);
    } else {
      setEnded(true);
    }
  }, [activeSlides.length, blank, currentSlide, ended, index, onExit, step, totalSteps]);

  const stepBackward = useCallback(() => {
    if (blank !== 'none') {
      setBlank('none');

      return;
    }

    if (ended) {
      setEnded(false);

      return;
    }

    if (step > 0) {
      setStep((s) => s - 1);

      return;
    }

    if (index > 0) {
      const prev = activeSlides[index - 1];

      setIndex(index - 1);
      setStep(prev ? countSlideSteps(prev.html) : 0);
    }
  }, [activeSlides, blank, ended, index, step]);

  const jumpTo = useCallback(
    (targetIdx: number) => {
      const clamped = Math.max(0, Math.min(activeSlides.length - 1, targetIdx));

      setEnded(false);
      setBlank('none');
      setIndex(clamped);
      setStep(0);
    },
    [activeSlides.length],
  );

  const toggleFullscreen = useCallback(() => {
    if (!root || !document.fullscreenEnabled) return;
    if (document.fullscreenElement === root) {
      void document.exitFullscreen().catch(() => undefined);
    } else {
      void root.requestFullscreen().catch(() => undefined);
    }
  }, [root]);

  const syncNotesPopup = useCallback(() => {
    updateSpeakerNotesPopup(notesWinRef.current, {
      ended,
      index,
      totalSlides: activeSlides.length,
      step,
      totalSteps,
      elapsedText: formatElapsed(elapsedSeconds),
      notes: currentNotes,
      nextTitle: nextSlide ? extractSlideTitle(nextSlide, index + 1) : null,
    });
  }, [
    activeSlides.length,
    currentNotes,
    elapsedSeconds,
    ended,
    index,
    nextSlide,
    step,
    totalSteps,
  ]);

  useEffect(() => {
    syncNotesPopup();
  }, [syncNotesPopup]);

  const openNotesWindow = useCallback(() => {
    if (notesWinRef.current && !notesWinRef.current.closed) {
      notesWinRef.current.focus();
      syncNotesPopup();

      return;
    }

    const win = openSpeakerNotesPopup((direction) => {
      window.dispatchEvent(new CustomEvent('fb-slides-present-nav', { detail: direction }));
    });

    if (!win) {
      setPopupBlockedNotice(true);

      return;
    }

    notesWinRef.current = win;
    setPopupBlockedNotice(false);
    syncNotesPopup();
  }, [syncNotesPopup]);

  useEffect(() => {
    const onNav = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail;

      if (detail === 'prev') stepBackward();

      if (detail === 'next') stepForward();
    };

    window.addEventListener('fb-slides-present-nav', onNav);

    return () => window.removeEventListener('fb-slides-present-nav', onNav);
  }, [stepBackward, stepForward]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || event.isComposing) return;
      const key = event.key.toLowerCase();
      if (
        (key === 'enter' || key === ' ') &&
        event.target instanceof Element &&
        event.target.closest('button, a, [role="button"]')
      ) {
        return;
      }

      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();

        if (blank !== 'none') {
          setBlank('none');

          return;
        }

        onExit();

        return;
      }

      if (key === 'b' || key === '.' || key === 'w' || key === ',') {
        event.preventDefault();
        if (event.repeat) return;
        const color = key === 'b' || key === '.' ? 'black' : 'white';
        setBlank((current) => (current === color ? 'none' : color));
      } else if (key === 'f' || (key === 's' && hasNotes)) {
        event.preventDefault();
        if (event.repeat) return;
        if (key === 'f') toggleFullscreen();
        else openNotesWindow();
      } else if (key === 'home' || key === 'end') {
        event.preventDefault();
        jumpTo(key === 'home' ? 0 : activeSlides.length - 1);
      } else if (/^[0-9]$/.test(key)) {
        event.preventDefault();
        const digits = digitBufferRef.current;
        const now = Date.now();
        digits.value = (now - digits.time < 700 ? digits.value : '') + key;
        digits.time = now;
        const parsed = Number(digits.value);
        if (parsed >= 1 && parsed <= activeSlides.length) jumpTo(parsed - 1);
      } else if (
        (key === ' ' && event.shiftKey) ||
        ['arrowleft', 'arrowup', 'backspace', 'pageup', 'p'].includes(key)
      ) {
        event.preventDefault();
        stepBackward();
      } else if (['arrowright', 'arrowdown', ' ', 'pagedown', 'enter', 'n'].includes(key)) {
        event.preventDefault();
        stepForward();
      }
    };

    window.addEventListener('keydown', onKeyDown, true);

    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [
    activeSlides.length,
    blank,
    hasNotes,
    jumpTo,
    onExit,
    openNotesWindow,
    stepBackward,
    stepForward,
    toggleFullscreen,
  ]);

  const fullScreenLabel = isFullscreen ? 'Exit full screen' : 'Full screen';
  const notesLabel = inlineNotesOpen ? 'Hide notes below slide' : 'Show notes below slide';

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onExit();
      }}
    >
      <DialogContent
        aria-describedby={undefined}
        className="fb-slides-present"
        data-size={deck.size}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          if (event.currentTarget instanceof HTMLElement) event.currentTarget.focus();
        }}
        ref={setRoot}
        showOverlay={false}
        tabIndex={-1}
        withCloseButton={false}
      >
        <DialogTitle className="fb-slides-sr-only">Presenting</DialogTitle>
        <div className="fb-slides-present__stage-wrap">
          {ended || !currentSlide ? (
            <button className="fb-slides-present__end fb-slide-up-1" onClick={onExit} type="button">
              <span>{currentSlide ? 'End of presentation.' : 'Every slide is skipped.'}</span>
              <small>Click or press Esc to exit.</small>
            </button>
          ) : (
            <div
              className={`fb-slides-present__slide-frame ${transitionClass}`}
              key={currentSlide.id}
              onAnimationEnd={(event) => {
                if (event.target === event.currentTarget) setTransitionClass('');
              }}
            >
              <SlideCanvas
                css={deck.css}
                faces={deck.faces}
                mode="present"
                onStageClick={stepForward}
                revealedSteps={step}
                size={deck.size}
                slide={currentSlide}
              />
            </div>
          )}
          {blank !== 'none' && (
            <button
              aria-label={blank === 'black' ? 'Black screen' : 'White screen'}
              className={`fb-slides-present__blank fb-slide-none is-${blank}`}
              onClick={() => setBlank('none')}
              type="button"
            />
          )}
          {currentSlide && (
            <div
              aria-label="Presentation controls"
              className="fb-slides-present__hud"
              role="toolbar"
            >
              <button
                className="fb-slide-left-1"
                aria-label="Previous slide"
                disabled={index === 0 && step === 0 && !ended && blank === 'none'}
                onClick={stepBackward}
                title="Previous slide"
                type="button"
              >
                <ChevronLeftIcon size={17} />
              </button>
              <span className="fb-slides-present__counter" aria-live="polite">
                {ended ? 'End' : `${index + 1} / ${activeSlides.length}`}
              </span>
              <button
                className="fb-slide-right-1"
                aria-label="Next slide"
                onClick={stepForward}
                title="Next slide"
                type="button"
              >
                <ChevronRightIcon size={17} />
              </button>
              <span className="fb-slides-present__sep" />
              {(['black', 'white'] as const).map((color) => {
                const label = color === 'black' ? 'Black screen (B)' : 'White screen (W)';

                return (
                  <button
                    className="fb-slide-up-1"
                    key={color}
                    aria-label={label}
                    aria-pressed={blank === color}
                    onClick={() => setBlank(blank === color ? 'none' : color)}
                    title={label}
                    type="button"
                  >
                    <span className={`fb-slides-present__swatch is-${color}`} />
                  </button>
                );
              })}
              {hasNotes && (
                <>
                  <button
                    className="fb-slide-up-1"
                    aria-label="Speaker notes"
                    onClick={openNotesWindow}
                    title="Open speaker notes in a separate window (S)"
                    type="button"
                  >
                    <BookOpenIcon size={17} />
                  </button>
                  <button
                    className="fb-slide-up-1"
                    aria-label={notesLabel}
                    aria-pressed={inlineNotesOpen}
                    onClick={() => {
                      setPopupBlockedNotice(false);
                      setInlineNotesOpen(!inlineNotesOpen);
                    }}
                    title={notesLabel}
                    type="button"
                  >
                    <MessageSquareTextIcon size={17} />
                  </button>
                </>
              )}
              {root?.ownerDocument.fullscreenEnabled && (
                <button
                  className="fb-slide-up-1"
                  aria-label={fullScreenLabel}
                  aria-pressed={isFullscreen}
                  onClick={toggleFullscreen}
                  title={`${fullScreenLabel} (F)`}
                  type="button"
                >
                  {isFullscreen ? <ChangeScreenModeIcon size={17} /> : <MaximizeIcon size={17} />}
                </button>
              )}
              <button
                className="fb-slide-up-1"
                aria-label="Exit presentation"
                onClick={onExit}
                title="Exit presentation (Esc)"
                type="button"
              >
                <XIcon size={17} />
              </button>
            </div>
          )}
        </div>
        {popupBlockedNotice && !inlineNotesOpen && hasNotes && blank === 'none' && (
          <div className="fb-slides-present__notes-banner" role="status">
            Allow pop-ups to open speaker notes in another window.
            <button
              className="fb-slide-up-1"
              type="button"
              onClick={() => setPopupBlockedNotice(false)}
            >
              Dismiss
            </button>
          </div>
        )}
        {inlineNotesOpen && hasNotes && blank === 'none' && (
          <div className="fb-slides-present__inline-notes">
            <div className="fb-slides-present__notes-row">
              <strong>
                Speaker notes · {index + 1} / {activeSlides.length}
              </strong>
              <div className="fb-slides-present__notes-timer">
                <span>{formatElapsed(elapsedSeconds)}</span>
                <button
                  className="fb-slide-up-1"
                  type="button"
                  onClick={() => setTimerPaused(!timerPaused)}
                >
                  {timerPaused ? 'Resume' : 'Pause'}
                </button>
                <button
                  className="fb-slide-up-1"
                  type="button"
                  onClick={() => setElapsedSeconds(0)}
                >
                  Reset
                </button>
              </div>
            </div>
            <p>{currentNotes || 'No speaker notes on this slide.'}</p>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
