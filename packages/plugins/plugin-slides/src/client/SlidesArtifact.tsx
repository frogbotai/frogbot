'use client';

import './slides.css';

import { useSidePanelLayer } from '@frogbotai/ui';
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
import { extractSpeakerNotes, normalizeDeck, type SlidesDeck } from '../schema.js';
import type { SelectedElementInfo } from './canvas-geometry.js';
import { EmptyDeckState } from './EmptyDeckState.js';
import { ExportDialog } from './ExportDialog.js';
import { FindReplaceBar } from './FindReplaceBar.js';
import { Inspector, type InspectorTab } from './Inspector.js';
import { PresentMode } from './PresentMode.js';
import { SlideCanvas } from './SlideCanvas.js';
import { SlideGrid } from './SlideGrid.js';
import { SlideRail } from './SlideRail.js';
import { SlideToolbar } from './SlideToolbar.js';
import { SpeakerNotesPane, StageFooter } from './SpeakerNotesPane.js';
import { useDeckHistory } from './useDeckHistory.js';
import { useSlidePanelSync } from './useSlidePanelSync.js';
import { useSlideShortcuts } from './useSlideShortcuts.js';

const ROTATING_TIPS = [
  'Double-click any text to edit it.',
  'Every edit saves automatically.',
  'Drag a slide thumbnail to change the order.',
  'Press ⌘Enter to present fullscreen.',
] as const;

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
  setActions,
  setContent,
  setPanelContext,
  streaming,
}: ArtifactViewProps<SlidesDeck>) {
  const deck = useMemo(() => normalizeDeck(content), [content]);
  const slideCount = deck.slides.length;
  const readOnly = streaming;

  const [pickedIndex, setPickedIndex] = useState(0);
  const [viewMode, setViewMode] = useState<'slide' | 'grid' | 'source'>('slide');
  const [presenting, setPresenting] = useState(false);
  const [presentStartId, setPresentStartId] = useState<string | undefined>(undefined);
  const [exportOpen, setExportOpen] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const [showRail, setShowRail] = useState(true);
  const [showNotes, setShowNotes] = useState(true);
  const [showInspector, setShowInspector] = useState(false);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('properties');
  const [insertMenuOpen, setInsertMenuOpen] = useState(false);
  const [addSlideMenuOpen, setAddSlideMenuOpen] = useState(false);
  const [selectedPath, setSelectedPath] = useState<ElementPath | null>(null);
  const [selectedInfo, setSelectedInfo] = useState<SelectedElementInfo | null>(null);
  const [zoom, setZoom] = useState<number | undefined>(undefined);
  const [followStream, setFollowStream] = useState(true);
  const [dragSlideIndex, setDragSlideIndex] = useState<number | null>(null);
  const [tipIndex, setTipIndex] = useState(0);

  const rootRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (streaming && followStream && slideCount > 0) setPickedIndex(slideCount - 1);
  }, [followStream, slideCount, streaming]);

  useEffect(() => {
    if (streaming) setFollowStream(true);
  }, [streaming]);

  useEffect(() => {
    const timer = setInterval(() => {
      setTipIndex((i) => (i + 1) % ROTATING_TIPS.length);
    }, 12_000);

    return () => clearInterval(timer);
  }, []);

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
    activeIndex,
    readOnly,
    title: artifact.title,
    setContent,
    onSelectIndex: (idx) => {
      setPickedIndex(idx);
      setAddSlideMenuOpen(false);
    },
    onClearSelection: clearSelection,
  });

  const handleInsertElement = useCallback(
    (spec: InsertElementSpec) => {
      if (!currentSlide || slideReadOnly) return;

      const { html, newPath } = insertElementIntoSlide(currentSlide.html, spec);

      history.updateCurrentSlideHtml(html);
      setSelectedPath(newPath);
      setInsertMenuOpen(false);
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
      if (slideCount === 0) return;

      setPresentStartId(fromBeginning ? deck.slides[0]?.id : currentSlide?.id);
      setPresenting(true);
    },
    [currentSlide?.id, deck.slides, slideCount],
  );

  useSlidePanelSync({
    slideCount,
    activeIndex,
    currentSlide,
    selectedInfo,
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
      setInspectorTab('theme');
      setShowInspector(true);
    },
    onOpenFind: () => setFindOpen(true),
    onToggleNotes: () => setShowNotes((v) => !v),
    onToggleRail: () => setShowRail((v) => !v),
    onToggleInspector: () => setShowInspector((v) => !v),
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
    onTogglePanels: () => {
      setShowRail((v) => !v);
      setShowInspector((v) => !v);
    },
    onUndo: history.handleUndo,
    onRedo: history.handleRedo,
    onDuplicateElement: handleDuplicateSelectedElement,
    onDuplicateSlide: history.handleDuplicateSlide,
    onDeleteElement: handleDeleteSelectedElement,
    onClearSelection: clearSelection,
    onZoomChange: (updater) => setZoom(updater),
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
    <div
      className="fb-slides"
      data-history={history.historyVersion}
      data-view={viewMode}
      ref={rootRef}
      tabIndex={-1}
    >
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
            Agent is adding {slideCount} {slideCount === 1 ? 'slide' : 'slides'}
            {followStream ? ' · Your view follows the agent.' : ''}
          </span>
          {!followStream ? (
            <button className="fb-slide-up-1" onClick={() => setFollowStream(true)} type="button">
              Follow agent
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
        canRedo={history.canRedo}
        canUndo={history.canUndo}
        findOpen={findOpen}
        insertMenuOpen={insertMenuOpen}
        inspectorTab={inspectorTab}
        onInsertElement={handleInsertElement}
        onOpenExport={() => setExportOpen(true)}
        onRedo={history.handleRedo}
        onToggleFind={() => setFindOpen((v) => !v)}
        onToggleInsertMenu={() => {
          setInsertMenuOpen((v) => !v);
          setAddSlideMenuOpen(false);
        }}
        onToggleInspectorTab={(targetTab) => {
          if (showInspector && inspectorTab === targetTab) {
            setShowInspector(false);
          } else {
            setInspectorTab(targetTab);
            setShowInspector(true);
          }
        }}
        onToggleNotes={() => setShowNotes((v) => !v)}
        onTriggerImageUpload={() => {
          setInsertMenuOpen(false);
          fileInputRef.current?.click();
        }}
        onUndo={history.handleUndo}
        onViewModeChange={setViewMode}
        onZoomChange={setZoom}
        readOnly={slideReadOnly}
        showInspector={showInspector}
        showNotes={showNotes}
        viewMode={viewMode}
        zoom={zoom}
      />

      {findOpen ? (
        <FindReplaceBar
          currentSlideIndex={activeIndex}
          deck={deck}
          onClose={() => setFindOpen(false)}
          onJumpToSlide={(idx) => {
            setPickedIndex(idx);
            setViewMode('slide');
          }}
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
          onOpenSlide={(idx) => {
            setPickedIndex(idx);
            setViewMode('slide');
          }}
          onSelectSlide={setPickedIndex}
          onToggleSkip={history.updateSlideMeta}
          readOnly={readOnly}
        />
      ) : (
        <div className="fb-slides-workspace">
          {showRail ? (
            <SlideRail
              activeIndex={activeIndex}
              addSlideMenuOpen={addSlideMenuOpen}
              deck={deck}
              onAddSlide={history.handleAddSlide}
              onDeleteSlide={history.handleDeleteSlide}
              onDragStart={onSlideDragStart}
              onDrop={onSlideDrop}
              onDuplicateSlide={history.handleDuplicateSlide}
              onSelectSlide={(idx) => {
                setFollowStream(false);
                setPickedIndex(idx);
              }}
              onToggleAddSlideMenu={() => {
                setAddSlideMenuOpen((v) => !v);
                setInsertMenuOpen(false);
              }}
              readOnly={readOnly}
            />
          ) : null}

          <div className="fb-slides-center">
            <div className="fb-slides-stage-area">
              {currentSlide ? (
                <div className="fb-slides-stage-frame">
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
                    zoom={zoom}
                  />
                </div>
              ) : null}
            </div>

            <StageFooter
              activeIndex={activeIndex}
              onNext={() => {
                setFollowStream(false);
                setPickedIndex((i) => Math.min(slideCount - 1, i + 1));
              }}
              onPrev={() => {
                setFollowStream(false);
                setPickedIndex((i) => Math.max(0, i - 1));
              }}
              slideCount={slideCount}
              tip={ROTATING_TIPS[tipIndex]}
            />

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
              onAskAgentAboutSelection={
                askAgent && selectedInfo
                  ? () => {
                      askAgent(
                        `On slide ${activeIndex + 1} (${currentSlide.id}), revise the selected <${selectedInfo.tag}>${selectedInfo.text ? ` ("${selectedInfo.text}")` : ''}.`,
                      );
                    }
                  : focusComposer
                    ? focusComposer
                    : undefined
              }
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
