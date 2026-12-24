'use client';

import './slides.css';

import { useSidePanel, useSidePanelLayer } from '@frogbotai/ui';
import type { ArtifactViewProps } from '@frogbotai/ui/chat/artifacts';
import {
  type ChangeEvent,
  type DragEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  deleteElementAtPath,
  duplicateElementAtPath,
  type ElementPath,
  insertElementIntoSlide,
  type InsertElementSpec,
} from '../html-patch.js';
import { sanitizeSlideHtml } from '../sanitizer.js';
import {
  extractSpeakerNotes,
  isSlideSkipped,
  normalizeDeck,
  slideDimensions,
  type SlidesDeck,
} from '../schema.js';
import type { SelectedElementInfo } from './canvas-geometry.js';
import { EmptyDeckState } from './EmptyDeckState.js';
import { ExportDialog } from './ExportDialog.js';
import { FindReplaceBar } from './FindReplaceBar.js';
import { InsertToolbar } from './InsertToolbar.js';
import { Inspector, type InspectorTab } from './Inspector.js';
import { PresentMode } from './PresentMode.js';
import { SlideCanvas } from './SlideCanvas.js';
import { SlideGrid } from './SlideGrid.js';
import { SlideRail } from './SlideRail.js';
import { SlideToolbar } from './SlideToolbar.js';
import { SpeakerNotesPane } from './SpeakerNotesPane.js';
import { useDeckHistory } from './useDeckHistory.js';
import { useSlidePanelSync } from './useSlidePanelSync.js';
import { useSlideShortcuts } from './useSlideShortcuts.js';

/**
 * Main FrogBot artifact view for `@frogbotai/plugin-slides`:
 * visual WYSIWYG slide stage, responsive thumbnail rail, Grid view, Properties & Theme inspector,
 * speaker notes, Find & Replace, undo/redo, Fullscreen Present mode with Speaker Notes window,
 * and PPTX / PDF / HTML / PNG export.
 */
export function SlidesArtifact({
  artifact,
  askAgent,
  content,
  focusComposer,
  readOnly: viewOnly,
  setActions,
  setContent,
  setPanelContext,
  streaming,
}: ArtifactViewProps<SlidesDeck> & { readOnly?: boolean }) {
  const panel = useSidePanel();
  const deck = useMemo(() => normalizeDeck(content), [content]);
  const slideCount = deck.slides.length;
  const hasVisibleSlides = deck.slides.some((slide) => !isSlideSkipped(slide));
  const readOnly = streaming || Boolean(viewOnly);
  const askAboutSlide =
    readOnly || !focusComposer
      ? undefined
      : () => {
          if (!panel?.expanded) return focusComposer();

          panel.setExpanded(false);
          requestAnimationFrame(focusComposer);
        };

  const [pickedIndex, setPickedIndex] = useState(0);
  const [viewMode, setViewMode] = useState<'slide' | 'grid' | 'source'>('slide');
  const [presenting, setPresenting] = useState(false);
  const [presentStartId, setPresentStartId] = useState<string | undefined>(undefined);
  const [exportOpen, setExportOpen] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const [showRail, setShowRail] = useState(true);
  const [showNotes, setShowNotes] = useState(false);
  const [showInspector, setShowInspector] = useState(false);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('properties');
  const [selectedPath, setSelectedPath] = useState<ElementPath | null>(null);
  const [selectedInfo, setSelectedInfo] = useState<SelectedElementInfo | null>(null);
  const [zoom, setZoom] = useState<number | undefined>(undefined);
  const [followStream, setFollowStream] = useState(true);
  const [dragSlideIndex, setDragSlideIndex] = useState<number | null>(null);
  const frameRef = useRef<HTMLDivElement>(null);

  const rootRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { revision, updatedBy } = artifact;
  const previous = useRef({ count: revision === 0 ? 0 : slideCount, revision });

  useEffect(() => {
    const { count, revision: lastRevision } = previous.current;
    const agentRefresh = updatedBy === 'agent' && revision > lastRevision;

    previous.current = { count: streaming ? Math.max(count, slideCount) : slideCount, revision };

    if (followStream && slideCount > count && (streaming || agentRefresh)) {
      setPickedIndex(slideCount - 1);
    }
  }, [followStream, revision, slideCount, streaming, updatedBy]);

  const resumeFollow = () => {
    setFollowStream(true);
    setPickedIndex(slideCount - 1);
  };

  const openSlide = (index: number) => {
    setFollowStream(false);
    setPickedIndex(index);
    setViewMode('slide');
  };

  const { width, height } = slideDimensions(deck.size);
  const changeZoom = (step: -1 | 0 | 1) => {
    const fit = (frameRef.current?.clientWidth || width) / width;

    setZoom((current) =>
      step === 0
        ? undefined
        : Math.max(0.05, Math.min(2, (current ?? fit) * (step > 0 ? 1.25 : 0.8))),
    );
  };

  const activeIndex = Math.min(pickedIndex, Math.max(0, slideCount - 1));
  const currentSlide = deck.slides[activeIndex];
  const currentSanitized = useMemo(
    () => (currentSlide ? sanitizeSlideHtml(currentSlide.html, currentSlide.id) : null),
    [currentSlide],
  );

  const slideReadOnly = readOnly || Boolean(currentSanitized?.held);

  const clearSelection = useCallback(() => {
    setSelectedPath(null);
    setSelectedInfo(null);
  }, []);

  useEffect(() => {
    clearSelection();
  }, [clearSelection, currentSlide?.id]);

  useSidePanelLayer(presenting || exportOpen || findOpen);

  const history = useDeckHistory({
    deck,
    artifact,
    activeIndex,
    readOnly,
    title: artifact.title,
    setContent,
    onSelectIndex: setPickedIndex,
    onClearSelection: clearSelection,
  });

  const handleInsertElement = useCallback(
    (spec: InsertElementSpec) => {
      if (!currentSlide || slideReadOnly) return;

      const { html, newPath } = insertElementIntoSlide(currentSlide.html, spec);

      history.updateCurrentSlideHtml(html);
      setSelectedPath(newPath);
    },
    [currentSlide, history, slideReadOnly],
  );

  const handleImageUpload = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];

    event.target.value = '';

    if (!file) return;

    const reader = new FileReader();

    reader.onload = () => {
      if (typeof reader.result === 'string') {
        handleInsertElement({ kind: 'image', src: reader.result, alt: file.name });
      }
    };

    reader.readAsDataURL(file);
  };

  const handleDeleteSelectedElement = useCallback(() => {
    if (!currentSlide || !selectedPath || slideReadOnly) return;

    const nextHtml = deleteElementAtPath(currentSlide.html, selectedPath);

    if (nextHtml !== currentSlide.html) {
      history.updateCurrentSlideHtml(nextHtml);
      clearSelection();
    }
  }, [clearSelection, currentSlide, history, selectedPath, slideReadOnly]);

  const handleDuplicateSelectedElement = useCallback(() => {
    if (!currentSlide || !selectedPath || slideReadOnly) return;

    const { html, newPath } = duplicateElementAtPath(currentSlide.html, selectedPath);

    if (html !== currentSlide.html) {
      history.updateCurrentSlideHtml(html);
      setSelectedPath(newPath);
    }
  }, [currentSlide, history, selectedPath, slideReadOnly]);

  const startPresenting = useCallback(
    (fromBeginning = false) => {
      if (!hasVisibleSlides) return;

      setPresentStartId(fromBeginning ? deck.slides[0]?.id : currentSlide?.id);
      setPresenting(true);
    },
    [currentSlide?.id, deck.slides, hasVisibleSlides],
  );

  const toggleInspector = () => {
    setViewMode('slide');
    setShowInspector((v) => !v);
  };

  useSlidePanelSync({
    slideCount,
    hasVisibleSlides,
    activeIndex,
    currentSlide,
    selectedInfo: viewMode === 'slide' && !streaming ? selectedInfo : null,
    viewMode,
    showNotes,
    showRail,
    showInspector,
    setActions,
    setPanelContext,
    onStartPresenting: startPresenting,
    onOpenExport: () => setExportOpen(true),
    onToggleGrid: () => setViewMode((m) => (m === 'grid' ? 'slide' : 'grid')),
    onOpenTheme: () => {
      setViewMode('slide');
      setInspectorTab('theme');
      setShowInspector(true);
    },
    onOpenFind: () => setFindOpen(true),
    onToggleNotes: () => setShowNotes((v) => !v),
    onToggleRail: () => setShowRail((v) => !v),
    onToggleInspector: toggleInspector,
    onToggleSource: () => setViewMode((m) => (m === 'source' ? 'slide' : 'source')),
  });

  useSlideShortcuts({
    rootRef,
    disabled: presenting || exportOpen,
    readOnly: slideReadOnly,
    viewMode,
    activeIndex,
    slideCount,
    currentSlide,
    selectedPath,
    selectedInfo,
    onStartPresenting: startPresenting,
    onOpenFind: () => setFindOpen(true),
    onAsk: askAboutSlide,
    onTogglePanels: toggleInspector,
    onUndo: history.handleUndo,
    onRedo: history.handleRedo,
    onDuplicateElement: handleDuplicateSelectedElement,
    onDuplicateSlide: history.handleDuplicateSlide,
    onDeleteElement: handleDeleteSelectedElement,
    onClearSelection: clearSelection,
    onZoomChange: changeZoom,
    onNavigateSlide: (updater) => {
      setFollowStream(false);
      setPickedIndex(updater);
    },
    onInsertElement: handleInsertElement,
    onUpdateSlideHtml: history.updateCurrentSlideHtml,
    onSelectPath: setSelectedPath,
  });

  const onSlideDragStart = (idx: number) => (event: DragEvent) => {
    if (readOnly) return;

    setDragSlideIndex(idx);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', String(idx));
  };

  const onSlideDrop = (targetIdx: number) => (event: DragEvent) => {
    event.preventDefault();

    if (readOnly) return;

    const fromIdx =
      dragSlideIndex !== null
        ? dragSlideIndex
        : Number.parseInt(event.dataTransfer.getData('text/plain'), 10);

    setDragSlideIndex(null);

    if (Number.isInteger(fromIdx) && fromIdx !== targetIdx) {
      history.handleMoveSlide(fromIdx, targetIdx);
    }
  };

  if (presenting && slideCount > 0) {
    return (
      <PresentMode
        deck={deck}
        initialSlideId={presentStartId}
        onExit={() => setPresenting(false)}
      />
    );
  }

  if (viewOnly && !streaming && slideCount === 0) {
    return <div className="fb-slides fb-slides--empty">This deck is empty.</div>;
  }

  if (slideCount === 0) {
    return (
      <EmptyDeckState
        onFocusComposer={focusComposer}
        onPickLayout={(layoutId) => history.handleAddSlide(layoutId, -1)}
        rootRef={rootRef}
        streaming={streaming}
      />
    );
  }

  const currentNotes = currentSlide ? extractSpeakerNotes(currentSlide) : '';

  return (
    <div className="fb-slides" data-view={viewMode} ref={rootRef} tabIndex={-1}>
      <input
        accept="image/*"
        className="fb-slides-sr-only"
        onChange={handleImageUpload}
        ref={fileInputRef}
        type="file"
      />

      {streaming ? (
        <div className="fb-slides-stream-banner" role="status">
          <span>
            {followStream
              ? 'Following new slides'
              : `Viewing slide ${activeIndex + 1} of ${slideCount}`}
          </span>
          {!followStream ? (
            <button className="fb-slide-up-1" onClick={resumeFollow} type="button">
              Follow agent
            </button>
          ) : null}
        </div>
      ) : null}

      {!streaming && !hasVisibleSlides ? (
        <div className="fb-slides-held-banner" role="status">
          <span>All slides are skipped. Show a slide to present or export.</span>
          {!readOnly ? (
            <button
              className="fb-slide-up-1"
              type="button"
              onClick={() => history.updateSlideMeta(activeIndex, { skipped: false })}
            >
              Show slide {activeIndex + 1}
            </button>
          ) : null}
        </div>
      ) : null}

      {currentSanitized?.held && currentSlide ? (
        <div className="fb-slides-held-banner" role="alert">
          <span>
            Slide {activeIndex + 1} is held read-only: {currentSanitized.holdReason}
          </span>
          {askAgent ? (
            <button
              className="fb-slide-up-1"
              onClick={() =>
                askAgent(
                  `Slide ${activeIndex + 1} (${currentSlide.id}) is held read-only because: ${currentSanitized.holdReason}. Please fix this slide.`,
                )
              }
              type="button"
            >
              Ask agent to fix
            </button>
          ) : null}
        </div>
      ) : null}

      <SlideToolbar
        undoAgent={history.undoAgent}
        redoAgent={history.redoAgent}
        canRedo={history.canRedo}
        canUndo={history.canUndo}
        deck={deck}
        showNotes={showNotes}
        showRail={showRail}
        onAddSlide={history.handleAddSlide}
        onToggleNotes={() => setShowNotes((v) => !v)}
        onToggleRail={() => setShowRail((v) => !v)}
        onZoomChange={changeZoom}
        canExport={hasVisibleSlides}
        inspectorTab={inspectorTab}
        onOpenExport={() => setExportOpen(true)}
        onRedo={history.handleRedo}
        onToggleFind={() => setFindOpen((v) => !v)}
        onToggleInspectorTab={(targetTab) => {
          if (showInspector && inspectorTab === targetTab) {
            setShowInspector(false);
          } else {
            setInspectorTab(targetTab);
            setShowInspector(true);
          }
        }}
        onUndo={history.handleUndo}
        onViewModeChange={setViewMode}
        readOnly={readOnly}
        showInspector={showInspector}
        viewMode={viewMode}
      />

      {findOpen ? (
        <FindReplaceBar
          currentSlideIndex={activeIndex}
          deck={deck}
          onClose={() => setFindOpen(false)}
          onJumpToSlide={openSlide}
          onUpdateDeck={(next) => history.commitDeck(next)}
          readOnly={readOnly}
        />
      ) : null}

      {viewMode === 'source' ? (
        <div className="fb-slides-source">
          <pre>{JSON.stringify(deck, null, 2)}</pre>
        </div>
      ) : viewMode === 'grid' ? (
        <SlideGrid
          activeIndex={activeIndex}
          deck={deck}
          onAddSlide={history.handleAddSlide}
          onDeleteSlide={history.handleDeleteSlide}
          onDragStart={onSlideDragStart}
          onDrop={onSlideDrop}
          onDuplicateSlide={history.handleDuplicateSlide}
          onOpenSlide={openSlide}
          onToggleSkip={history.updateSlideMeta}
          readOnly={readOnly}
        />
      ) : (
        <div className="fb-slides-workspace">
          {showRail ? (
            <SlideRail
              activeIndex={activeIndex}
              deck={deck}
              onDeleteSlide={history.handleDeleteSlide}
              onDragStart={onSlideDragStart}
              onDrop={onSlideDrop}
              onDuplicateSlide={history.handleDuplicateSlide}
              onSelectSlide={openSlide}
              readOnly={readOnly}
            />
          ) : null}

          <div className="fb-slides-center">
            <div className="fb-slides-stage-area">
              {currentSlide ? (
                <div
                  className="fb-slides-stage-frame"
                  data-fit={zoom === undefined}
                  ref={frameRef}
                  style={{
                    width:
                      zoom === undefined
                        ? `min(100cqw, calc(100cqh * ${width / height}))`
                        : width * zoom,
                  }}
                >
                  <SlideCanvas
                    css={deck.css}
                    faces={deck.faces}
                    mode={slideReadOnly ? 'thumbnail' : 'edit'}
                    onChangeHtml={history.updateCurrentSlideHtml}
                    onSelectPath={(path, info) => {
                      setSelectedPath(path);
                      setSelectedInfo(info);
                    }}
                    selectedPath={selectedPath}
                    size={deck.size}
                    slide={currentSlide}
                  />
                </div>
              ) : null}
            </div>

            {!slideReadOnly ? (
              <InsertToolbar
                onInsert={handleInsertElement}
                onUpload={() => fileInputRef.current?.click()}
                onAsk={askAboutSlide}
                selected={selectedInfo}
              />
            ) : null}

            {showNotes && currentSlide ? (
              <SpeakerNotesPane
                notes={currentNotes}
                onChangeNotes={(next) => history.updateSlideMeta(activeIndex, { notes: next })}
                readOnly={readOnly}
                slideId={currentSlide.id}
                slideIndex={activeIndex}
              />
            ) : null}
          </div>

          {showInspector && currentSlide ? (
            <Inspector
              deck={deck}
              onApplyLayout={history.handleApplyLayout}
              onAskAgentAboutSelection={askAboutSlide}
              onClose={() => setShowInspector(false)}
              onDeleteElement={handleDeleteSelectedElement}
              onDuplicateElement={handleDuplicateSelectedElement}
              onSelectPathAfterReorder={(nextHtml, nextPath) => {
                history.updateCurrentSlideHtml(nextHtml);
                setSelectedPath(nextPath);
              }}
              onTabChange={setInspectorTab}
              onUpdateDeck={(nextDeck) => history.commitDeck(nextDeck)}
              onUpdateSlideHtml={history.updateCurrentSlideHtml}
              onUpdateSlideMeta={(patch) => history.updateSlideMeta(activeIndex, patch)}
              readOnly={slideReadOnly}
              selected={selectedInfo}
              slide={currentSlide}
              slideIndex={activeIndex}
              tab={inspectorTab}
            />
          ) : null}
        </div>
      )}

      {exportOpen ? (
        <ExportDialog
          currentSlideIndex={activeIndex}
          deck={deck}
          onClose={() => setExportOpen(false)}
          streaming={streaming}
          title={artifact.title}
        />
      ) : null}
    </div>
  );
}
