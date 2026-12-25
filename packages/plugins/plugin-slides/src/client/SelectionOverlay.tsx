'use client';

import './SelectionOverlay.css';

import type { MouseEvent as ReactMouseEvent } from 'react';

import type { CanvasRect, SnapGuide } from './canvas-geometry.js';

const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

type SelectionOverlayProps = {
  hover: CanvasRect | null;
  selected: CanvasRect | null;
  guides: SnapGuide[];
  scale: number;
  editing: boolean;
  onResize: (handle: string, event: ReactMouseEvent) => void;
  onRotate: (event: ReactMouseEvent) => void;
};

function boxStyle({ x, y, w, h }: CanvasRect) {
  return { left: x, top: y, width: w, height: h };
}

export function SelectionOverlay({
  hover,
  selected,
  guides,
  scale,
  editing,
  onResize,
  onRotate,
}: SelectionOverlayProps) {
  return (
    <>
      {hover ? <div className="fb-slides-hover-box" style={boxStyle(hover)} /> : null}

      {selected ? (
        <div
          className={`fb-slides-selection-box ${editing ? 'is-editing' : ''}`}
          data-narrow={selected.w * scale < 22}
          data-short={selected.h * scale < 22}
          role="presentation"
          style={boxStyle(selected)}
        >
          {!editing ? (
            <>
              {HANDLES.map((handle) => (
                <button
                  aria-label={`Resize ${handle}`}
                  className={`fb-slides-handle fb-slides-handle--${handle} fb-slide-none`}
                  key={handle}
                  onMouseDown={(event) => onResize(handle, event)}
                  tabIndex={-1}
                  type="button"
                />
              ))}
              <button
                aria-label="Rotate element"
                className="fb-slides-rotate-handle fb-slide-none"
                onMouseDown={onRotate}
                tabIndex={-1}
                title="Drag to rotate (Shift for 15° steps)"
                type="button"
              />
            </>
          ) : null}
        </div>
      ) : null}

      {guides.length > 0 ? (
        <div aria-hidden="true" className="fb-slides-guides-layer">
          {guides.map(({ orientation, position, label }) => (
            <div
              className={`fb-slides-guide fb-slides-guide--${orientation}`}
              key={orientation}
              style={orientation === 'v' ? { left: position } : { top: position }}
            >
              {label ? <span>{label}</span> : null}
            </div>
          ))}
        </div>
      ) : null}
    </>
  );
}
