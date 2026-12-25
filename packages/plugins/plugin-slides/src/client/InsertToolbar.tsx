'use client';

import './InsertToolbar.css';

import { Popover, PopoverContent, PopoverTrigger, Tooltip } from '@frogbotai/ui';
import {
  ChevronDownIcon,
  ImageIcon,
  SparklesIcon,
  SquareIcon,
  TableIcon,
} from '@frogbotai/ui/icons';
import { type ChangeEvent, useRef, useState } from 'react';

import type { InsertElementSpec } from '../html-patch.js';
import { renderShapeSvg } from '../hydrate.js';
import { SLIDE_ICON_NAMES, slideIconSvgMarkup } from '../icons.js';
import { ALLOWED_SHAPE_KINDS } from '../sanitizer.js';
import { type SelectedElementInfo, selectionName } from './canvas-geometry.js';

type InsertToolbarProps = {
  onInsert: (spec: InsertElementSpec) => void;
  onAsk?: () => void;
  selected: SelectedElementInfo | null;
};

/** Keep insertion tools near the stage, with the same artwork used in the deck. */
export function InsertToolbar({ onInsert, onAsk, selected }: InsertToolbarProps) {
  const [open, setOpen] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const insert = (spec: InsertElementSpec) => {
    setOpen(false);
    onInsert(spec);
  };

  const insertImage = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];

    event.target.value = '';

    if (!file) return;

    const reader = new FileReader();

    reader.onload = () => {
      if (typeof reader.result === 'string') {
        insert({ kind: 'image', src: reader.result, alt: file.name });
      }
    };

    reader.readAsDataURL(file);
  };

  return (
    <div className="fb-slides-insert" role="toolbar" aria-label="Insert elements">
      <Tooltip label="Text box (T)">
        <button
          className="fb-slide-up-1"
          aria-label="Text box"
          onClick={() => insert({ kind: 'text' })}
          type="button"
        >
          <svg aria-hidden width="18" height="18" viewBox="0 0 20 20">
            <path
              d="M3 6V3h14v3M10 3v14M7 17h6"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      </Tooltip>
      <Tooltip label="Image from device">
        <button
          className="fb-slide-up-1"
          aria-label="Image from device"
          onClick={() => fileInput.current?.click()}
          type="button"
        >
          <ImageIcon aria-hidden size={18} />
        </button>
      </Tooltip>
      <input accept="image/*" hidden onChange={insertImage} ref={fileInput} type="file" />
      <Tooltip label="Table (⇧T)">
        <button
          className="fb-slide-up-1"
          aria-label="Table"
          onClick={() => insert({ kind: 'table' })}
          type="button"
        >
          <TableIcon aria-hidden size={18} />
        </button>
      </Tooltip>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            aria-label="Shapes and icons"
            className="fb-slide-up-1"
            title="Shapes and icons"
            type="button"
          >
            <SquareIcon aria-hidden size={17} />
            <ChevronDownIcon aria-hidden size={11} />
          </button>
        </PopoverTrigger>
        <PopoverContent
          side="top"
          className="fb-slides-popover fb-slides-insert-menu"
          aria-label="Shapes and icons"
        >
          <div className="fb-slides-popover__section">Shapes</div>
          <div className="fb-slides-popover__chips">
            {ALLOWED_SHAPE_KINDS.map((shape) => (
              <button
                aria-label={shape}
                className="fb-slide-up-1"
                key={shape}
                onClick={() => insert({ kind: 'shape', shape })}
                title={shape}
                type="button"
              >
                <span aria-hidden dangerouslySetInnerHTML={{ __html: renderShapeSvg(shape) }} />
              </button>
            ))}
          </div>
          <button
            className="fb-slide-right-1"
            onClick={() => insert({ kind: 'connector' })}
            type="button"
          >
            Connector arrow
          </button>
          <div className="fb-slides-popover__section">Icons</div>
          <div className="fb-slides-popover__chips">
            {SLIDE_ICON_NAMES.map((iconName) => (
              <button
                aria-label={iconName}
                className="fb-slide-up-1"
                key={iconName}
                onClick={() => insert({ kind: 'icon', iconName })}
                title={iconName}
                type="button"
              >
                <span
                  aria-hidden
                  dangerouslySetInnerHTML={{ __html: slideIconSvgMarkup(iconName) }}
                />
              </button>
            ))}
          </div>
        </PopoverContent>
      </Popover>
      {onAsk ? (
        <button
          className="fb-slides-ask fb-slide-up-1"
          aria-label={selected ? `Ask agent about this ${selectionName(selected)}` : 'Ask agent'}
          title={
            selected ? `Ask agent about this ${selectionName(selected)} (⌘')` : "Ask agent (⌘')"
          }
          data-selection={Boolean(selected)}
          onClick={onAsk}
          type="button"
        >
          <SparklesIcon aria-hidden size={17} />
          <span>{selected ? `Ask about ${selectionName(selected)}` : 'Ask agent'}</span>
        </button>
      ) : null}
    </div>
  );
}
