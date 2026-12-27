'use client';

import type { ArtifactAction, ArtifactPanelContext } from '@frogbotai/ui/chat/artifacts';
import { useEffect, useRef } from 'react';

import { extractSlideTitle, type SlideRecord, type SlidesDeck } from '../schema.js';
import { type SelectedElementInfo, selectionName } from './canvas-geometry.js';

export type UseSlidePanelSyncOptions = {
  slideCount: number;
  hasVisibleSlides: boolean;
  activeIndex: number;
  currentSlide: SlideRecord | undefined;
  selectedInfo: SelectedElementInfo | null;
  viewMode: 'slide' | 'grid' | 'source';
  showNotes: boolean;
  showRail: boolean;
  showInspector: boolean;
  setActions: (actions: readonly ArtifactAction<SlidesDeck>[]) => void;
  setPanelContext: (context: ArtifactPanelContext | undefined) => void;
  onStartPresenting: (fromBeginning: boolean) => void;
  onOpenExport: () => void;
  onToggleGrid: () => void;
  onOpenTheme: () => void;
  onOpenFind: () => void;
  onToggleNotes: () => void;
  onToggleRail: () => void;
  onToggleInspector: () => void;
  onToggleSource: () => void;
};

/** Keeps FrogBot's side-panel action bar, ••• menu, and what the panel sends with the next message synced with the active slide. */
export function useSlidePanelSync(options: UseSlidePanelSyncOptions): void {
  const {
    slideCount,
    hasVisibleSlides,
    activeIndex,
    currentSlide,
    selectedInfo,
    viewMode,
    showNotes,
    showRail,
    showInspector,
    setActions,
    setPanelContext,
  } = options;

  const handlers = useRef(options);

  useEffect(() => {
    handlers.current = options;
  });

  useEffect(() => {
    setActions([
      {
        label: 'Present',
        primary: true,
        disabled: !hasVisibleSlides,
        onSelect: () => handlers.current.onStartPresenting(false),
      },
      {
        label: 'Present from beginning',
        disabled: !hasVisibleSlides,
        onSelect: () => handlers.current.onStartPresenting(true),
      },
      {
        label: 'Export…',
        disabled: !hasVisibleSlides,
        onSelect: () => handlers.current.onOpenExport(),
      },
      {
        label: viewMode === 'grid' ? 'One slide view' : 'Grid / Canvas view',
        disabled: slideCount === 0,
        onSelect: () => handlers.current.onToggleGrid(),
      },
      {
        label: 'Theme & colors',
        disabled: slideCount === 0,
        onSelect: () => handlers.current.onOpenTheme(),
      },
      {
        label: 'Find & replace',
        disabled: slideCount === 0,
        onSelect: () => handlers.current.onOpenFind(),
      },
      {
        label: showNotes ? 'Hide speaker notes' : 'Show speaker notes',
        onSelect: () => handlers.current.onToggleNotes(),
      },
      {
        label: showRail ? 'Hide slide thumbnails' : 'Show slide thumbnails',
        onSelect: () => handlers.current.onToggleRail(),
      },
      {
        label: showInspector ? 'Hide properties panel' : 'Show properties panel',
        onSelect: () => handlers.current.onToggleInspector(),
      },
      {
        label: viewMode === 'source' ? 'Back to slides' : 'View JSON source',
        onSelect: () => handlers.current.onToggleSource(),
      },
    ]);
  }, [hasVisibleSlides, setActions, showInspector, showNotes, showRail, slideCount, viewMode]);

  useEffect(() => {
    if (!currentSlide) {
      setPanelContext(undefined);

      return;
    }

    const heading = extractSlideTitle(currentSlide, activeIndex);
    const label = selectedInfo
      ? `Slide ${activeIndex + 1} › ${selectionName(selectedInfo)}`
      : `Slide ${activeIndex + 1}`;

    const selectionParts = [
      `slideId: ${currentSlide.id} (${activeIndex + 1}/${slideCount})`,
      heading ? `heading: "${heading}"` : null,
      selectedInfo ? `selected <${selectedInfo.tag}> at path ${selectedInfo.path}` : null,
      selectedInfo?.text ? `text: "${selectedInfo.text}"` : null,
    ].filter(Boolean);

    setPanelContext({
      label,
      selection: selectionParts.join(' · '),
    });
  }, [activeIndex, currentSlide, selectedInfo, setPanelContext, slideCount]);
}
