'use client';

import './PresentMode.css';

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
import { useEffect, useMemo, useRef, useState } from 'react';

import {
  extractSlideTitle,
  extractSpeakerNotes,
  isSlideSkipped,
  type SlidesDeck,
} from '../schema.js';
import { SlideCanvas } from './SlideCanvas.js';
import { openSpeakerNotesPopup, updateSpeakerNotesPopup } from './speaker-notes-window.js';
import { useSlidePlayer } from './useSlidePlayer.js';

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

export function PresentMode({ deck, initialSlideId, onExit }: PresentModeProps) {
  const activeSlides = useMemo(
    () => deck.slides.filter((slide) => !isSlideSkipped(slide)),
    [deck.slides],
  );

  const hasNotes = useMemo(
    () => activeSlides.some((slide) => extractSpeakerNotes(slide).trim()),
    [activeSlides],
  );

  const player = useSlidePlayer(activeSlides, initialSlideId, onExit);
  const { index, currentSlide, step, totalSteps, ended, blank, setBlank } = player;
  const [inlineNotesOpen, setInlineNotesOpen] = useState(false);
  const [popupBlockedNotice, setPopupBlockedNotice] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [timerPaused, setTimerPaused] = useState(false);

  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  const notesWinRef = useRef<Window | null>(null);
  const digitBufferRef = useRef({ value: '', time: 0 });

  const nextSlide = activeSlides.at(index + 1);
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

  const latestPlayer = useRef(player);

  useEffect(() => {
    latestPlayer.current = player;
  });

  const toggleFullscreen = () => {
    if (!root || !document.fullscreenEnabled) return;

    if (document.fullscreenElement === root) {
      void document.exitFullscreen().catch(() => undefined);
    } else {
      void root.requestFullscreen().catch(() => undefined);
    }
  };

  const syncNotesPopup = () =>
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

  useEffect(syncNotesPopup);

  const openNotesWindow = () => {
    if (notesWinRef.current && !notesWinRef.current.closed) {
      notesWinRef.current.focus();

      return;
    }

    notesWinRef.current = openSpeakerNotesPopup((direction) => latestPlayer.current[direction]());
    setPopupBlockedNotice(!notesWinRef.current);
    syncNotesPopup();
  };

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
        player.jumpTo(key === 'home' ? 0 : activeSlides.length - 1);
      } else if (/^[0-9]$/.test(key)) {
        event.preventDefault();
        const digits = digitBufferRef.current;
        const now = Date.now();
        digits.value = (now - digits.time < 700 ? digits.value : '') + key;
        digits.time = now;
        const parsed = Number(digits.value);
        if (parsed >= 1 && parsed <= activeSlides.length) player.jumpTo(parsed - 1);
      } else if (
        (key === ' ' && event.shiftKey) ||
        ['arrowleft', 'arrowup', 'backspace', 'pageup', 'p'].includes(key)
      ) {
        event.preventDefault();
        player.previous();
      } else if (['arrowright', 'arrowdown', ' ', 'pagedown', 'enter', 'n'].includes(key)) {
        event.preventDefault();
        player.next();
      }
    };

    window.addEventListener('keydown', onKeyDown, true);

    return () => window.removeEventListener('keydown', onKeyDown, true);
  });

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
              className={`fb-slides-present__slide-frame ${player.transitionClass}`}
              key={currentSlide.id}
              onAnimationEnd={(event) => {
                if (event.target === event.currentTarget) player.clearTransition();
              }}
            >
              <SlideCanvas
                css={deck.css}
                faces={deck.faces}
                mode="present"
                onStageClick={player.next}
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
                onClick={player.previous}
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
                onClick={player.next}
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
