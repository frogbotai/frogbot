'use client';

import type { InsertElementSpec } from '../html-patch.js';
import { SLIDE_ICON_NAMES } from '../icons.js';
import { ALLOWED_SHAPE_KINDS, type SlideShapeKind } from '../sanitizer.js';
import type { InspectorTab } from './Inspector.js';

export type SlideToolbarProps = {
  viewMode: 'slide' | 'grid' | 'source';
  onViewModeChange: (mode: 'slide' | 'grid' | 'source') => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  readOnly: boolean;
  insertMenuOpen: boolean;
  onToggleInsertMenu: () => void;
  onInsertElement: (spec: InsertElementSpec) => void;
  onTriggerImageUpload: () => void;
  showInspector: boolean;
  inspectorTab: InspectorTab;
  onToggleInspectorTab: (tab: InspectorTab) => void;
  showNotes: boolean;
  onToggleNotes: () => void;
  findOpen: boolean;
  onToggleFind: () => void;
  zoom: number | undefined;
  onZoomChange: (next: number | undefined) => void;
  onOpenExport: () => void;
};

/** Top editing toolbar for SlidesArtifact: view switcher, undo/redo, Insert menu, Theme, Inspect, Notes, Find, Zoom, Export. */
export function SlideToolbar({
  viewMode,
  onViewModeChange,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  readOnly,
  insertMenuOpen,
  onToggleInsertMenu,
  onInsertElement,
  onTriggerImageUpload,
  showInspector,
  inspectorTab,
  onToggleInspectorTab,
  showNotes,
  onToggleNotes,
  findOpen,
  onToggleFind,
  zoom,
  onZoomChange,
  onOpenExport,
}: SlideToolbarProps) {
  return (
    <div aria-label="Slide tools" className="fb-slides-toolbar" role="toolbar">
      <div className="fb-slides-toolbar__group">
        <div aria-label="View mode" className="fb-slides-segmented" role="group">
          <button
            aria-pressed={viewMode === 'slide'}
            className={`fb-slide-up-1 ${viewMode === 'slide' ? 'is-active' : ''}`}
            onClick={() => onViewModeChange('slide')}
            type="button"
          >
            Slide
          </button>
          <button
            aria-pressed={viewMode === 'grid'}
            className={`fb-slide-up-1 ${viewMode === 'grid' ? 'is-active' : ''}`}
            onClick={() => onViewModeChange('grid')}
            type="button"
          >
            Grid
          </button>
        </div>

        <button
          className="fb-slide-up-1"
          aria-label="Undo"
          disabled={!canUndo}
          onClick={onUndo}
          title="Undo (⌘Z)"
          type="button"
        >
          ↶
        </button>
        <button
          className="fb-slide-up-1"
          aria-label="Redo"
          disabled={!canRedo}
          onClick={onRedo}
          title="Redo (⇧⌘Z)"
          type="button"
        >
          ↷
        </button>
      </div>

      <div className="fb-slides-toolbar__group">
        <div className="fb-slides-popover-wrap">
          <button
            className="fb-slide-up-1"
            aria-expanded={insertMenuOpen}
            disabled={readOnly || viewMode !== 'slide'}
            onClick={onToggleInsertMenu}
            title="Insert element"
            type="button"
          >
            + Insert
          </button>
          {insertMenuOpen ? (
            <div className="fb-slides-popover fb-slides-insert-menu" role="menu">
              <button
                className="fb-slide-right-1"
                onClick={() => onInsertElement({ kind: 'text' })}
                role="menuitem"
                type="button"
              >
                <span>Text box</span>
                <kbd>T</kbd>
              </button>
              <button
                className="fb-slide-right-1"
                onClick={() => onInsertElement({ kind: 'table', rows: 4, cols: 3 })}
                role="menuitem"
                type="button"
              >
                <span>Table</span>
                <kbd>⇧T</kbd>
              </button>
              <button
                className="fb-slide-right-1"
                onClick={() => onInsertElement({ kind: 'connector', route: 'straight' })}
                role="menuitem"
                type="button"
              >
                <span>Connector arrow</span>
              </button>
              <button
                className="fb-slide-right-1"
                onClick={onTriggerImageUpload}
                role="menuitem"
                type="button"
              >
                <span>Image from device…</span>
              </button>

              <div className="fb-slides-popover__section">Shapes</div>
              <div className="fb-slides-popover__chips">
                {ALLOWED_SHAPE_KINDS.map((shape: SlideShapeKind) => (
                  <button
                    className="fb-slide-up-1"
                    key={shape}
                    onClick={() => onInsertElement({ kind: 'shape', shape })}
                    type="button"
                  >
                    {shape}
                  </button>
                ))}
              </div>

              <div className="fb-slides-popover__section">Icons</div>
              <div className="fb-slides-popover__chips fb-slides-popover__chips--scroll">
                {SLIDE_ICON_NAMES.map((iconName) => (
                  <button
                    className="fb-slide-up-1"
                    key={iconName}
                    onClick={() => onInsertElement({ kind: 'icon', iconName })}
                    type="button"
                  >
                    {iconName}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>

        <button
          className={`fb-slide-up-1 ${showInspector && inspectorTab === 'theme' ? 'is-active' : ''}`}
          onClick={() => onToggleInspectorTab('theme')}
          title="Theme & colors"
          type="button"
        >
          Theme
        </button>

        <button
          className={`fb-slide-up-1 ${showInspector && inspectorTab === 'properties' ? 'is-active' : ''}`}
          onClick={() => onToggleInspectorTab('properties')}
          title="Properties panel (⌘\)"
          type="button"
        >
          Inspect
        </button>

        <button
          className={`fb-slide-up-1 ${showNotes ? 'is-active' : ''}`}
          onClick={onToggleNotes}
          title="Toggle speaker notes"
          type="button"
        >
          Notes
        </button>

        <button
          className={`fb-slide-up-1 ${findOpen ? 'is-active' : ''}`}
          onClick={onToggleFind}
          title="Find & replace (⌘F)"
          type="button"
        >
          Find
        </button>
      </div>

      <div className="fb-slides-toolbar__group">
        {viewMode === 'slide' ? (
          <div className="fb-slides-zoom" title="Zoom: ⌘0 or ⇧1 fit, ⌘+ / ⌘− step">
            <button
              className="fb-slide-up-1"
              aria-label="Zoom out"
              onClick={() => onZoomChange(Math.max(0.2, (zoom ?? 0.5) - 0.1))}
              type="button"
            >
              −
            </button>
            <button
              className="fb-slide-up-1"
              aria-label="Zoom to fit"
              onClick={() => onZoomChange(undefined)}
              type="button"
            >
              {zoom === undefined ? 'Fit' : `${Math.round(zoom * 100)}%`}
            </button>
            <button
              className="fb-slide-up-1"
              aria-label="Zoom in"
              onClick={() => onZoomChange(Math.min(1.5, (zoom ?? 0.5) + 0.1))}
              type="button"
            >
              +
            </button>
          </div>
        ) : null}

        <button
          className="fb-slide-up-1"
          onClick={onOpenExport}
          title="Export PPTX, PDF, HTML, PNG"
          type="button"
        >
          Export
        </button>
      </div>
    </div>
  );
}
