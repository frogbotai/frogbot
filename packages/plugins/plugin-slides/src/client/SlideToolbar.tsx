'use client';

import './SlideToolbar.css';

import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuItemIndicator,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@frogbotai/ui';
import {
  CheckIcon,
  ChevronDownIcon,
  DashboardIcon,
  DownloadIcon,
  MinusIcon,
  NoteIcon,
  PaletteIcon,
  PlusSignIcon,
  RedoIcon,
  SearchIcon,
  SettingIcon,
  SidebarLeftIcon,
  SquareIcon,
} from '@frogbotai/ui/icons';
import { useState } from 'react';

import {
  createSlideFromLayout,
  DEFAULT_DECK_CSS,
  SLIDE_LAYOUTS,
  type SlideLayoutId,
} from '../layouts.js';
import type { SlidesDeck } from '../schema.js';
import type { InspectorTab } from './Inspector.js';
import { SlideCanvas } from './SlideCanvas.js';

type ViewProps = {
  viewMode: 'slide' | 'grid' | 'source';
  onViewModeChange: (mode: 'slide' | 'grid' | 'source') => void;
  showNotes: boolean;
  showRail: boolean;
  onToggleNotes: () => void;
  onToggleRail: () => void;
  onToggleFind: () => void;
  onZoomChange: (step: -1 | 0 | 1) => void;
};

function ViewMenu({
  viewMode,
  onViewModeChange,
  showNotes,
  showRail,
  onToggleNotes,
  onToggleRail,
  onToggleFind,
  onZoomChange,
}: ViewProps) {
  const editing = viewMode === 'slide';
  const [find, setFind] = useState(false);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button className="fb-slide-up-1" type="button">
          View <ChevronDownIcon aria-hidden size={13} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="fb-slides-view"
        onCloseAutoFocus={(event) => {
          if (find) {
            event.preventDefault();
            setFind(false);
            onToggleFind();
          }
        }}
      >
        <DropdownMenuRadioGroup
          value={viewMode}
          onValueChange={(value) => onViewModeChange(value === 'grid' ? 'grid' : 'slide')}
        >
          <DropdownMenuRadioItem className="fb-dropdown-menu__item fb-slide-right-1" value="slide">
            <SquareIcon aria-hidden />
            Slide{' '}
            <DropdownMenuItemIndicator>
              <CheckIcon aria-hidden />
            </DropdownMenuItemIndicator>
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem className="fb-dropdown-menu__item fb-slide-right-1" value="grid">
            <DashboardIcon aria-hidden />
            Grid{' '}
            <DropdownMenuItemIndicator>
              <CheckIcon aria-hidden />
            </DropdownMenuItemIndicator>
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuCheckboxItem
          className="fb-dropdown-menu__item fb-slide-right-1"
          checked={showRail}
          disabled={!editing}
          onCheckedChange={onToggleRail}
        >
          <SidebarLeftIcon aria-hidden />
          Thumbnails{' '}
          <DropdownMenuItemIndicator>
            <CheckIcon aria-hidden />
          </DropdownMenuItemIndicator>
        </DropdownMenuCheckboxItem>
        <DropdownMenuCheckboxItem
          className="fb-dropdown-menu__item fb-slide-right-1"
          checked={showNotes}
          disabled={!editing}
          onCheckedChange={onToggleNotes}
        >
          <NoteIcon aria-hidden />
          Speaker notes{' '}
          <DropdownMenuItemIndicator>
            <CheckIcon aria-hidden />
          </DropdownMenuItemIndicator>
        </DropdownMenuCheckboxItem>
        <DropdownMenuItem onSelect={() => setFind(true)}>
          <SearchIcon aria-hidden />
          Find
        </DropdownMenuItem>
        {editing ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => onZoomChange(1)}>
              <PlusSignIcon aria-hidden />
              Zoom in
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => onZoomChange(-1)}>
              <MinusIcon aria-hidden />
              Zoom out
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => onZoomChange(0)}>Fit slide</DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

type AddSlideProps = {
  deck: SlidesDeck;
  onAddSlide: (layout: SlideLayoutId) => void;
};

function AddSlide({ deck, onAddSlide }: AddSlideProps) {
  const [open, setOpen] = useState(false);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button aria-label="Add slide" className="fb-slide-up-1" type="button" title="Add slide">
          <PlusSignIcon aria-hidden size={17} />
          <span>Add slide</span>
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        aria-label="Choose layout"
        className="fb-slides-popover fb-slides-layout-popover"
      >
        {SLIDE_LAYOUTS.map((layout) => (
          <button
            className="fb-slide-up-1"
            key={layout.id}
            onClick={() => {
              setOpen(false);
              onAddSlide(layout.id);
            }}
            title={layout.description}
            type="button"
          >
            <span aria-hidden className="fb-slides-layout-preview" inert>
              <SlideCanvas
                css={deck.css ?? DEFAULT_DECK_CSS}
                mode="thumbnail"
                size={deck.size}
                slide={createSlideFromLayout(layout.id, [])}
              />
            </span>
            {layout.label}
          </button>
        ))}
      </PopoverContent>
    </Popover>
  );
}

export type SlideToolbarProps = ViewProps &
  AddSlideProps & {
    undoAgent?: boolean;
    redoAgent?: boolean;
    canUndo: boolean;
    canRedo: boolean;
    canExport: boolean;
    onUndo: () => void;
    onRedo: () => void;
    readOnly: boolean;
    showInspector: boolean;
    inspectorTab: InspectorTab;
    onToggleInspectorTab: (tab: InspectorTab) => void;
    onOpenExport: () => void;
  };

/** Deck-level actions stay available while the canvas tools follow the selected slide. */
export function SlideToolbar({
  deck,
  onAddSlide,
  undoAgent,
  redoAgent,
  canUndo,
  canRedo,
  canExport,
  onUndo,
  onRedo,
  readOnly,
  showInspector,
  inspectorTab,
  onToggleInspectorTab,
  onOpenExport,
  ...view
}: SlideToolbarProps) {
  return (
    <div aria-label="Slide tools" className="fb-slides-toolbar" role="toolbar">
      <ViewMenu {...view} />
      {!readOnly && view.viewMode !== 'source' ? (
        <AddSlide deck={deck} onAddSlide={onAddSlide} />
      ) : null}
      <div className="fb-slides-toolbar__group">
        {!readOnly ? (
          <>
            <button
              className="fb-slide-up-1"
              aria-label="Undo"
              disabled={!canUndo}
              onClick={onUndo}
              title={undoAgent ? 'Undo agent edit' : 'Undo'}
              type="button"
            >
              <RedoIcon aria-hidden className="fb-slides-undo" size={17} />
            </button>
            <button
              className="fb-slide-up-1"
              aria-label="Redo"
              disabled={!canRedo}
              onClick={onRedo}
              title={redoAgent ? 'Redo agent edit' : 'Redo'}
              type="button"
            >
              <RedoIcon aria-hidden size={17} />
            </button>
          </>
        ) : null}
        {!readOnly && view.viewMode === 'slide' ? (
          <>
            <button
              aria-label="Theme"
              aria-pressed={showInspector && inspectorTab === 'theme'}
              className="fb-slide-up-1"
              onClick={() => onToggleInspectorTab('theme')}
              title="Theme and colors"
              type="button"
            >
              <PaletteIcon aria-hidden size={18} />
            </button>
            <button
              aria-label="Inspect"
              aria-pressed={showInspector && inspectorTab === 'properties'}
              className="fb-slide-up-1"
              onClick={() => onToggleInspectorTab('properties')}
              title="Slide properties"
              type="button"
            >
              <SettingIcon aria-hidden size={18} />
            </button>
          </>
        ) : null}
        <button
          aria-label="Export"
          className="fb-slide-up-1"
          disabled={!canExport}
          onClick={onOpenExport}
          title={canExport ? 'Export presentation' : 'Show a slide to export this deck'}
          type="button"
        >
          <DownloadIcon aria-hidden size={18} />
        </button>
      </div>
    </div>
  );
}
