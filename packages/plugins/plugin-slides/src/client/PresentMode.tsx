'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import {
  extractSlideTitle,
  extractSpeakerNotes,
  isSlideSkipped,
  resolveSlideTransition,
  type SlideRecord,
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
  const activeSlides = useMemo<SlideRecord[]>(() => {
    const visible = deck.slides.filter((s) => !isSlideSkipped(s));

    return visible.length > 0 ? visible : deck.slides;
  }, [deck.slides]);

  const initialIdx = useMemo(() => {
    if (!initialSlideId) return 0;

    const found = activeSlides.findIndex((s) => s.id === initialSlideId);

    return found === -1 ? 0 : found;
  }, [activeSlides, initialSlideId]);

  const [index, setIndex] = useState(initialIdx);
  const [step, setStep] = useState(0);
  const [ended, setEnded] = useState(false);
  const [blank, setBlank] = useState<'none' | 'black' | 'white'>('none');
  const [transitionClass, setTransitionClass] = useState<string>('');
  const [inlineNotesOpen, setInlineNotesOpen] = useState(false);
  const [popupBlockedNotice, setPopupBlockedNotice] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [timerPaused, setTimerPaused] = useState(false);

  const rootRef = useRef<HTMLDivElement>(null);
  const notesWinRef = useRef<Window | null>(null);
  const digitBufferRef = useRef<{ value: string; timer?: ReturnType<typeof setTimeout> }>({
    value: '',
  });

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
    let sentinel: { release?: () => Promise<void> } | null = null;
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<{ release?: () => Promise<void> }> };
    };

    nav.wakeLock
      ?.request('screen')
      .then((lock) => {
        sentinel = lock;
      })
      .catch(() => undefined);

    return () => {
      void sentinel?.release?.();
    };
  }, []);

  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));

    document.addEventListener('fullscreenchange', onFs);

    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  useEffect(
    () => () => {
      if (notesWinRef.current && !notesWinRef.current.closed) {
        notesWinRef.current.close();
      }

      if (document.fullscreenElement) {
        void document.exitFullscreen().catch(() => undefined);
      }
    },
    [],
  );

  useEffect(() => {
    rootRef.current?.focus();
  }, []);

  const triggerTransition = useCallback((leaving: SlideRecord | undefined) => {
    const kind = leaving ? resolveSlideTransition(leaving) : 'none';

    if (kind === 'none') {
      setTransitionClass('');

      return;
    }

    setTransitionClass(`is-transition-${kind}`);
    setTimeout(() => setTransitionClass(''), kind === 'magic' ? 480 : kind === 'push' ? 420 : 320);
  }, []);

  const stepForward = useCallback(() => {
    if (blank !== 'none') {
      setBlank('none');

      return;
    }

    if (ended) {
      onExit();

      return;
    }

    if (step < totalSteps) {
      setStep((s) => s + 1);

      return;
    }

    if (index < activeSlides.length - 1) {
      triggerTransition(activeSlides[index]);
      setIndex((i) => i + 1);
      setStep(0);
    } else {
      setEnded(true);
    }
  }, [activeSlides, blank, ended, index, onExit, step, totalSteps, triggerTransition]);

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

      setIndex((i) => i - 1);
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
    const el = rootRef.current;

    if (!el) return;

    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined);
    } else {
      void el.requestFullscreen?.().catch(() => undefined);
    }
  }, []);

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
      setInlineNotesOpen(true);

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

      if (event.key === 'b' || event.key === 'B' || event.key === '.') {
        event.preventDefault();
        setBlank((cur) => (cur === 'black' ? 'none' : 'black'));

        return;
      }

      if (event.key === 'w' || event.key === 'W' || event.key === ',') {
        event.preventDefault();
        setBlank((cur) => (cur === 'white' ? 'none' : 'white'));

        return;
      }

      if (event.key === 'f' || event.key === 'F') {
        event.preventDefault();
        toggleFullscreen();

        return;
      }

      if (event.key === 's' || event.key === 'S') {
        event.preventDefault();
        openNotesWindow();

        return;
      }

      if (event.key === 'Home') {
        event.preventDefault();
        jumpTo(0);

        return;
      }

      if (event.key === 'End') {
        event.preventDefault();
        jumpTo(activeSlides.length - 1);

        return;
      }

      if (/^[0-9]$/.test(event.key) && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault();

        const buf = digitBufferRef.current;

        if (buf.timer) clearTimeout(buf.timer);

        buf.value += event.key;

        const parsed = Number.parseInt(buf.value, 10);

        if (parsed >= 1 && parsed <= activeSlides.length) jumpTo(parsed - 1);

        buf.timer = setTimeout(() => {
          buf.value = '';
        }, 700);

        return;
      }

      if (event.key === ' ' && event.shiftKey) {
        event.preventDefault();
        stepBackward();

        return;
      }

      if (
        event.key === 'ArrowRight' ||
        event.key === 'ArrowDown' ||
        event.key === ' ' ||
        event.key === 'PageDown' ||
        event.key === 'Enter' ||
        event.key === 'n' ||
        event.key === 'N'
      ) {
        event.preventDefault();
        stepForward();

        return;
      }

      if (
        event.key === 'ArrowLeft' ||
        event.key === 'ArrowUp' ||
        event.key === 'Backspace' ||
        event.key === 'PageUp' ||
        event.key === 'p' ||
        event.key === 'P'
      ) {
        event.preventDefault();
        stepBackward();
      }
    };

    window.addEventListener('keydown', onKeyDown, true);

    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [
    activeSlides.length,
    blank,
    jumpTo,
    onExit,
    openNotesWindow,
    stepBackward,
    stepForward,
    toggleFullscreen,
  ]);

  const progressPct =
    activeSlides.length > 0
      ? ((ended ? activeSlides.length : index + 1) / activeSlides.length) * 100
      : 0;

  return (
    <div
      aria-label="Presenting"
      aria-modal="true"
      className="fb-slides-present"
      ref={rootRef}
      role="dialog"
      tabIndex={-1}
    >
      <div className="fb-slides-present__stage-wrap">
        {ended ? (
          <button className="fb-slides-present__end fb-slide-up-1" onClick={onExit} type="button">
            <span>End of presentation.</span>
            <small>Click or press Esc to exit.</small>
          </button>
        ) : currentSlide ? (
          <div className={`fb-slides-present__slide-frame ${transitionClass}`}>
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
        ) : null}

        {blank !== 'none' ? (
          <button
            aria-label={blank === 'black' ? 'Black screen' : 'White screen'}
            className={`fb-slides-present__blank fb-slide-none is-${blank}`}
            onClick={() => setBlank('none')}
            type="button"
          />
        ) : null}
      </div>

      {inlineNotesOpen ? (
        <div className="fb-slides-present__inline-notes">
          {popupBlockedNotice ? (
            <p className="fb-slides-present__notes-banner">
              Couldn&apos;t open a notes window here (no pop-ups, or one was blocked), so the notes
              are below the slide.
            </p>
          ) : null}
          <div className="fb-slides-present__notes-row">
            <div>
              <strong>
                Speaker notes · {index + 1} / {activeSlides.length}
              </strong>
              <p>{currentNotes || 'No speaker notes on this slide.'}</p>
            </div>
            <div className="fb-slides-present__notes-timer">
              <span>{formatElapsed(elapsedSeconds)}</span>
              <button
                className="fb-slide-up-1"
                onClick={() => setTimerPaused((p) => !p)}
                type="button"
              >
                {timerPaused ? 'Resume' : 'Pause'}
              </button>
              <button className="fb-slide-up-1" onClick={() => setElapsedSeconds(0)} type="button">
                Reset
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <div aria-hidden="true" className="fb-slides-present__progress">
        <div style={{ width: `${progressPct}%` }} />
      </div>

      <div aria-label="Presentation controls" className="fb-slides-present__hud" role="toolbar">
        <button
          aria-label="Previous slide"
          className="fb-slide-left-1"
          disabled={index === 0 && step === 0 && !ended}
          onClick={stepBackward}
          type="button"
        >
          ←
        </button>
        <span className="fb-slides-present__counter">
          {ended ? 'End' : `${index + 1} / ${activeSlides.length}`}
        </span>
        <button
          aria-label="Next slide"
          className="fb-slide-right-1"
          onClick={stepForward}
          type="button"
        >
          →
        </button>
        <span className="fb-slides-present__sep" />
        <button
          className="fb-slide-up-1"
          onClick={() => setBlank((cur) => (cur === 'black' ? 'none' : 'black'))}
          title="Black screen (B)"
          type="button"
        >
          B
        </button>
        <button
          className="fb-slide-up-1"
          onClick={() => setBlank((cur) => (cur === 'white' ? 'none' : 'white'))}
          title="White screen (W)"
          type="button"
        >
          W
        </button>
        <button
          className="fb-slide-up-1"
          onClick={openNotesWindow}
          title="Speaker notes window (S)"
          type="button"
        >
          Speaker notes
        </button>
        <button
          className="fb-slide-up-1"
          onClick={() => setInlineNotesOpen((v) => !v)}
          title="Toggle notes bar below slide"
          type="button"
        >
          {inlineNotesOpen ? 'Hide notes' : 'Notes bar'}
        </button>
        <button
          className="fb-slide-up-1"
          onClick={toggleFullscreen}
          title="Fullscreen (F)"
          type="button"
        >
          {isFullscreen ? 'Windowed' : 'Fullscreen'}
        </button>
        <button className="is-exit fb-slide-up-1" onClick={onExit} title="Exit (Esc)" type="button">
          Exit
        </button>
      </div>
    </div>
  );
}
