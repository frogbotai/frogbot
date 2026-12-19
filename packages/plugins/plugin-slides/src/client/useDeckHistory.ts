'use client';

import { useCallback, useRef, useState } from 'react';

import { patchSlideTransition } from '../html-patch.js';
import {
  createSlideFromLayout,
  createStarterDeck,
  DEFAULT_DECK_CSS,
  DEFAULT_DECK_FACES,
  getSlideLayout,
  type SlideLayoutId,
} from '../layouts.js';
import {
  extractSpeakerNotes,
  type SlideRecord,
  type SlidesDeck,
  uniqueSlideId,
  unskipSlide,
  withSpeakerNotes,
} from '../schema.js';

const MAX_UNDO_HISTORY = 50;

/** Undo/redo history and slide-level deck mutations (add, duplicate, delete, reorder, layout, notes). */
export function useDeckHistory({
  deck,
  activeIndex,
  readOnly,
  title,
  setContent,
  onSelectIndex,
  onClearSelection,
}: {
  deck: SlidesDeck;
  activeIndex: number;
  readOnly: boolean;
  title: string | null;
  setContent: (next: SlidesDeck) => void;
  onSelectIndex: (idx: number) => void;
  onClearSelection: () => void;
}) {
  const undoStackRef = useRef<SlidesDeck[]>([]);
  const redoStackRef = useRef<SlidesDeck[]>([]);
  const [historyVersion, setHistoryVersion] = useState(0);

  const commitDeck = useCallback(
    (nextDeck: SlidesDeck, recordUndo = true) => {
      if (readOnly) return;

      if (recordUndo) {
        undoStackRef.current = [...undoStackRef.current.slice(-(MAX_UNDO_HISTORY - 1)), deck];
        redoStackRef.current = [];
        setHistoryVersion((v) => v + 1);
      }

      setContent(nextDeck);
    },
    [deck, readOnly, setContent],
  );

  const canUndo = undoStackRef.current.length > 0 && !readOnly;
  const canRedo = redoStackRef.current.length > 0 && !readOnly;

  const handleUndo = useCallback(() => {
    if (readOnly || undoStackRef.current.length === 0) return;

    const prev = undoStackRef.current[undoStackRef.current.length - 1];

    undoStackRef.current = undoStackRef.current.slice(0, -1);
    redoStackRef.current = [...redoStackRef.current, deck];
    setHistoryVersion((v) => v + 1);
    setContent(prev);
  }, [deck, readOnly, setContent]);

  const handleRedo = useCallback(() => {
    if (readOnly || redoStackRef.current.length === 0) return;

    const next = redoStackRef.current[redoStackRef.current.length - 1];

    redoStackRef.current = redoStackRef.current.slice(0, -1);
    undoStackRef.current = [...undoStackRef.current, deck];
    setHistoryVersion((v) => v + 1);
    setContent(next);
  }, [deck, readOnly, setContent]);

  const updateCurrentSlideHtml = useCallback(
    (nextHtml: string) => {
      const current = deck.slides[activeIndex];

      if (!current) return;

      const notes = extractSpeakerNotes({ html: nextHtml });

      commitDeck({
        ...deck,
        slides: deck.slides.map((s, idx) =>
          idx === activeIndex ? { ...s, html: nextHtml, ...(notes ? { notes } : {}) } : s,
        ),
      });
    },
    [activeIndex, commitDeck, deck],
  );

  const updateSlideMeta = useCallback(
    (targetIdx: number, patch: Partial<SlideRecord>) => {
      const target = deck.slides[targetIdx];

      if (!target) return;

      let updated: SlideRecord = { ...target, ...patch };

      if (patch.skipped === false) updated = unskipSlide(updated);

      if (patch.transition !== undefined) {
        updated = { ...updated, html: patchSlideTransition(updated.html, patch.transition) };
      }

      if (patch.notes !== undefined) {
        updated = withSpeakerNotes(updated, patch.notes);
      }

      commitDeck({
        ...deck,
        slides: deck.slides.map((s, idx) => (idx === targetIdx ? updated : s)),
      });
    },
    [commitDeck, deck],
  );

  const handleAddSlide = useCallback(
    (layoutId: SlideLayoutId = 'title-body', insertAfterIdx = activeIndex) => {
      if (readOnly) return;

      if (deck.slides.length === 0) {
        commitDeck(createStarterDeck(layoutId, title ?? 'Untitled deck'));
        onSelectIndex(0);

        return;
      }

      const newSlide = createSlideFromLayout(
        layoutId,
        deck.slides.map((s) => s.id),
      );

      const nextSlides = [...deck.slides];
      const insertAt = Math.min(nextSlides.length, Math.max(0, insertAfterIdx + 1));

      nextSlides.splice(insertAt, 0, newSlide);

      commitDeck({
        ...deck,
        css: deck.css ?? DEFAULT_DECK_CSS,
        faces: deck.faces ?? { ...DEFAULT_DECK_FACES },
        slides: nextSlides,
      });

      onSelectIndex(insertAt);
    },
    [activeIndex, commitDeck, deck, onSelectIndex, readOnly, title],
  );

  const handleDuplicateSlide = useCallback(
    (idx: number) => {
      if (readOnly) return;

      const source = deck.slides[idx];

      if (!source) return;

      const newId = uniqueSlideId(
        deck.slides.map((s) => s.id),
        `${source.id}-copy`,
      );

      const html = source.html.replace(/(<section\b[^>]*\bid=)(["'])[^"']*\2/i, `$1"${newId}"`);
      const nextSlides = [...deck.slides];

      nextSlides.splice(idx + 1, 0, { ...source, id: newId, html });
      commitDeck({ ...deck, slides: nextSlides });
      onSelectIndex(idx + 1);
    },
    [commitDeck, deck, onSelectIndex, readOnly],
  );

  const handleDeleteSlide = useCallback(
    (idx: number) => {
      if (readOnly || deck.slides.length <= 1) return;

      const nextSlides = deck.slides.filter((_, at) => at !== idx);

      const cover = deck.cover === deck.slides[idx]?.id ? nextSlides[0]?.id : deck.cover;

      commitDeck({ ...deck, cover, slides: nextSlides });
      onSelectIndex(Math.max(0, Math.min(idx, nextSlides.length - 1)));
    },
    [commitDeck, deck, onSelectIndex, readOnly],
  );

  const handleMoveSlide = useCallback(
    (fromIdx: number, toIdx: number) => {
      if (readOnly || fromIdx === toIdx) return;

      if (
        fromIdx < 0 ||
        fromIdx >= deck.slides.length ||
        toIdx < 0 ||
        toIdx >= deck.slides.length
      ) {
        return;
      }

      const nextSlides = [...deck.slides];
      const [moved] = nextSlides.splice(fromIdx, 1);

      if (!moved) return;

      nextSlides.splice(toIdx, 0, moved);
      commitDeck({ ...deck, slides: nextSlides });
      onSelectIndex(toIdx);
    },
    [commitDeck, deck, onSelectIndex, readOnly],
  );

  const handleApplyLayout = useCallback(
    (layoutId: SlideLayoutId) => {
      const current = deck.slides[activeIndex];

      if (!current || readOnly) return;

      const layout = getSlideLayout(layoutId);
      const existingNotes = extractSpeakerNotes(current);
      const replaced = withSpeakerNotes(
        { ...current, html: layout.createHtml(current.id) },
        existingNotes,
      );

      updateCurrentSlideHtml(replaced.html);
      onClearSelection();
    },
    [activeIndex, deck.slides, onClearSelection, readOnly, updateCurrentSlideHtml],
  );

  return {
    canRedo,
    canUndo,
    commitDeck,
    handleAddSlide,
    handleApplyLayout,
    handleDeleteSlide,
    handleDuplicateSlide,
    handleMoveSlide,
    handleRedo,
    handleUndo,
    historyVersion,
    updateCurrentSlideHtml,
    updateSlideMeta,
  };
}
