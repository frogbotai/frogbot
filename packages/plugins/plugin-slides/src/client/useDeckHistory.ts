'use client';

import type { ArtifactViewProps } from '@frogbotai/ui/chat/artifacts';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';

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

type Snapshot = { deck: SlidesDeck; slideId?: string; agent: boolean };

type History = { undo: Snapshot[]; redo: Snapshot[] };

function remember(history: History, snapshot: Snapshot): History {
  return { undo: [...history.undo.slice(1 - MAX_UNDO_HISTORY), snapshot], redo: [] };
}

/** Undo/redo history and slide-level deck mutations (add, duplicate, delete, reorder, layout, notes). */
export function useDeckHistory({
  deck,
  artifact,
  activeIndex,
  readOnly,
  title,
  setContent,
  onSelectIndex,
  onClearSelection,
}: {
  deck: SlidesDeck;
  artifact: ArtifactViewProps<SlidesDeck>['artifact'];
  activeIndex: number;
  readOnly: boolean;
  title: string | null;
  setContent: (next: SlidesDeck) => void;
  onSelectIndex: (idx: number) => void;
  onClearSelection: () => void;
}) {
  const [history, setHistory] = useState<History>({ undo: [], redo: [] });
  const { id, revision, updatedBy } = artifact;
  const slideId = deck.slides[activeIndex]?.id;
  const stable = useRef<{ id: typeof id; revision: number; deck: SlidesDeck } | null>(null);

  useLayoutEffect(() => {
    const previous = stable.current;

    if (readOnly) {
      if (previous?.id === id && updatedBy === 'person' && revision === previous.revision + 1) {
        stable.current = { ...previous, revision };
      }

      return;
    }

    stable.current = { id, revision, deck };
    if (!previous) return;

    if (previous.id !== id || revision < previous.revision || revision > previous.revision + 1) {
      setHistory({ undo: [], redo: [] });
      onClearSelection();

      return;
    }

    if (revision === previous.revision || previous.revision === 0) return;
    if (JSON.stringify(previous.deck) === JSON.stringify(deck)) return;

    onClearSelection();
    if (updatedBy === 'agent') {
      const changed = previous.deck.slides.find(
        (slide, at) => slide.html !== deck.slides[at]?.html,
      );

      setHistory((current) =>
        remember(current, { deck: previous.deck, slideId: changed?.id ?? slideId, agent: true }),
      );
    } else {
      setHistory({ undo: [], redo: [] });
    }
  }, [deck, id, onClearSelection, readOnly, revision, slideId, updatedBy]);

  const applyDeck = useCallback(
    (next: SlidesDeck) => {
      stable.current = { id, revision, deck: next };
      setContent(next);
    },
    [id, revision, setContent],
  );

  const commitDeck = useCallback(
    (nextDeck: SlidesDeck) => {
      if (readOnly) return;

      setHistory((current) => remember(current, { deck, slideId, agent: false }));
      applyDeck(nextDeck);
    },
    [applyDeck, deck, readOnly, slideId],
  );

  const restore = (direction: keyof History) => {
    const snapshot = history[direction].at(-1);

    if (readOnly || !snapshot) return;

    const other = direction === 'undo' ? 'redo' : 'undo';

    setHistory({
      ...history,
      [direction]: history[direction].slice(0, -1),
      [other]: [...history[other], { deck, slideId, agent: snapshot.agent }],
    });

    const index = snapshot.deck.slides.findIndex((slide) => slide.id === snapshot.slideId);

    onClearSelection();
    if (index >= 0) onSelectIndex(index);
    applyDeck(snapshot.deck);
  };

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
    canRedo: !readOnly && history.redo.length > 0,
    canUndo: !readOnly && history.undo.length > 0,
    undoAgent: history.undo.at(-1)?.agent,
    redoAgent: history.redo.at(-1)?.agent,
    commitDeck,
    handleAddSlide,
    handleApplyLayout,
    handleDeleteSlide,
    handleDuplicateSlide,
    handleMoveSlide,
    handleRedo: () => restore('redo'),
    handleUndo: () => restore('undo'),
    updateCurrentSlideHtml,
    updateSlideMeta,
  };
}
