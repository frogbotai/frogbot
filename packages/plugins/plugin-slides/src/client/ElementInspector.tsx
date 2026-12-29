'use client';

import { CopyIcon, DeleteIcon, LockIcon, SparklesIcon } from '@frogbotai/ui/icons';
import { useMemo } from 'react';

import {
  patchElementAttributes,
  patchElementStyles,
  reorderElementZOrder,
  toggleElementLock,
  type ZOrderDirection,
} from '../html-patch.js';
import { slideDimensions, type SlideRecord, type SlidesDeck } from '../schema.js';
import { CURATED_GOOGLE_FONTS } from '../theme-presets.js';
import { contrastRatio, suggestReadableShade } from '../themes.js';
import { type SelectedElementInfo, selectionName } from './canvas-geometry.js';
import { ElementTypeControls } from './ElementTypeControls.js';
import { AlignmentSample } from './TextFormatToolbar.js';

const FONT_WEIGHTS = [
  ['300', 'Light'],
  ['400', 'Regular'],
  ['500', 'Medium'],
  ['600', 'Semibold'],
  ['700', 'Bold'],
  ['800', 'Extra bold'],
  ['900', 'Black'],
];

const ALIGNMENTS = [
  ['left', 'Left', 'Align left'],
  ['center', 'Center', 'Center horizontally'],
  ['right', 'Right', 'Align right'],
] as const;

const LAYERS = [
  ['front', 'Front', 'Bring to front (⇧⌘↑)'],
  ['forward', 'Forward', 'Bring forward (⌘↑)'],
  ['backward', 'Back', 'Send backward (⌘↓)'],
  ['back', 'Bottom', 'Send to back (⇧⌘↓)'],
] as const;

export type ElementInspectorProps = {
  deck: SlidesDeck;
  slide: SlideRecord;
  selected: SelectedElementInfo;
  readOnly: boolean;
  onUpdateDeck: (nextDeck: SlidesDeck) => void;
  onUpdateSlideHtml: (nextHtml: string) => void;
  onDuplicateElement: () => void;
  onDeleteElement: () => void;
  onSelectPathAfterReorder: (nextHtml: string, nextPath: string | null) => void;
  onAskAgentAboutSelection?: () => void;
};

export function ElementInspector({
  deck,
  slide,
  selected,
  readOnly,
  onUpdateDeck,
  onUpdateSlideHtml,
  onDuplicateElement,
  onDeleteElement,
  onSelectPathAfterReorder,
  onAskAgentAboutSelection,
}: ElementInspectorProps) {
  const disabled = readOnly || selected.locked;
  const contrast = useMemo(() => {
    if (!selected.isText) return null;

    return contrastRatio(selected.color, selected.sectionBackgroundColor);
  }, [selected]);

  const minReadableContrast = selected.fontSize >= 44 ? 3 : 4.5;
  const hasPoorContrast = contrast !== null && contrast < minReadableContrast;

  const patchStyle = (styles: Record<string, string | null>) =>
    onUpdateSlideHtml(patchElementStyles(slide.html, selected.path, styles));

  const patchAttr = (attrs: Record<string, string | null>) =>
    onUpdateSlideHtml(patchElementAttributes(slide.html, selected.path, attrs));

  const handleZOrder = (direction: ZOrderDirection) => {
    const { html, newPath } = reorderElementZOrder(slide.html, selected.path, direction);

    onSelectPathAfterReorder(html, newPath);
  };

  const alignToSlide = (alignment: (typeof ALIGNMENTS)[number][0]) => {
    const { width, margin } = slideDimensions(deck.size);
    const left = {
      left: margin,
      center: Math.round((width - selected.width) / 2),
      right: Math.max(0, width - margin - selected.width),
    }[alignment];

    patchStyle({ position: 'absolute', left: `${left}px` });
  };

  return (
    <div className="fb-slides-element-props">
      <section className="fb-slides-prop-group">
        <div className="fb-slides-element-header">
          <span className="fb-slides-element-tag">{selectionName(selected)}</span>
          <div className="fb-slides-element-actions">
            <button
              className="fb-slide-up-1"
              disabled={readOnly}
              onClick={() => onUpdateSlideHtml(toggleElementLock(slide.html, selected.path))}
              aria-label={selected.locked ? 'Unlock element' : 'Lock element'}
              aria-pressed={selected.locked}
              title={selected.locked ? 'Unlock element' : 'Lock element'}
              type="button"
            >
              <LockIcon aria-hidden size={16} />
            </button>
            <button
              className="fb-slide-up-1"
              disabled={readOnly}
              onClick={onDuplicateElement}
              aria-label="Duplicate element"
              title="Duplicate (⌘D)"
              type="button"
            >
              <CopyIcon aria-hidden size={16} />
            </button>
            <button
              className="fb-slide-up-1"
              disabled={disabled}
              onClick={onDeleteElement}
              aria-label="Delete element"
              title="Delete"
              type="button"
            >
              <DeleteIcon aria-hidden size={16} />
            </button>
          </div>
        </div>
        {onAskAgentAboutSelection ? (
          <button
            className="fb-slides-ask-btn fb-slide-up-1"
            onClick={onAskAgentAboutSelection}
            type="button"
          >
            <SparklesIcon aria-hidden size={16} />
            Ask agent about this {selectionName(selected)}
          </button>
        ) : null}
      </section>

      {selected.isText ? (
        <section className="fb-slides-prop-group">
          <h4>Typography</h4>
          <label className="fb-slides-field">
            <span>Font</span>
            <select
              disabled={disabled}
              onChange={(e) => {
                const face = CURATED_GOOGLE_FONTS.find((f) => f.family === e.target.value);

                if (!face) return;

                const key = face.family.toLowerCase().replace(/[^a-z0-9]+/g, '-');
                const html = patchElementStyles(slide.html, selected.path, {
                  fontFamily: `'${face.family}', system-ui, sans-serif`,
                });

                onUpdateDeck({
                  ...deck,
                  faces: { ...deck.faces, [key]: face },
                  slides: deck.slides.map((item) =>
                    item.id === slide.id ? { ...item, html } : item,
                  ),
                });
              }}
              value={selected.fontFamily}
            >
              {!CURATED_GOOGLE_FONTS.some((face) => face.family === selected.fontFamily) ? (
                <option value={selected.fontFamily}>{selected.fontFamily}</option>
              ) : null}
              {CURATED_GOOGLE_FONTS.map((face) => (
                <option key={face.family} value={face.family}>
                  {face.family}
                </option>
              ))}
            </select>
          </label>

          <div className="fb-slides-prop-grid-2">
            <label className="fb-slides-field">
              <span>Size (px)</span>
              <input
                disabled={disabled}
                max={300}
                min={12}
                onChange={(e) => patchStyle({ fontSize: `${e.target.value}px` })}
                type="number"
                value={selected.fontSize}
              />
            </label>
            <label className="fb-slides-field">
              <span>Weight</span>
              <select
                disabled={disabled}
                onChange={(e) => patchStyle({ fontWeight: e.target.value })}
                value={selected.fontWeight}
              >
                {!FONT_WEIGHTS.some(([weight]) => weight === selected.fontWeight) ? (
                  <option value={selected.fontWeight}>{selected.fontWeight}</option>
                ) : null}
                {FONT_WEIGHTS.map(([weight, label]) => (
                  <option key={weight} value={weight}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="fb-slides-btn-row">
            {(['left', 'center', 'right', 'justify'] as const).map((align) => (
              <button
                aria-label={`Align ${align}`}
                aria-pressed={selected.textAlign === align}
                title={`Align ${align}`}
                className={`fb-slide-up-1 ${selected.textAlign === align ? 'is-active' : ''}`}
                disabled={disabled}
                key={align}
                onClick={() => patchStyle({ textAlign: align })}
                type="button"
              >
                <AlignmentSample align={align} />
              </button>
            ))}
            <button
              aria-label="Italic"
              aria-pressed={selected.fontStyle === 'italic'}
              title="Italic"
              className={`fb-slide-up-1 ${selected.fontStyle === 'italic' ? 'is-active' : ''}`}
              disabled={disabled}
              onClick={() =>
                patchStyle({
                  fontStyle: selected.fontStyle === 'italic' ? 'normal' : 'italic',
                })
              }
              type="button"
            >
              <em>I</em>
            </button>
          </div>

          <label className="fb-slides-field">
            <span>Color</span>
            <div className="fb-slides-color-input">
              <input
                disabled={disabled}
                onChange={(e) => patchStyle({ color: e.target.value })}
                type="color"
                value={selected.color}
              />
              <span>{selected.color}</span>
            </div>
          </label>

          {contrast !== null ? (
            <div className={`fb-slides-contrast ${hasPoorContrast ? 'is-poor' : ''}`}>
              <span>
                Contrast {contrast.toFixed(1)}:1 {hasPoorContrast ? '· Poor contrast' : '· Good'}
              </span>
              {hasPoorContrast ? (
                <button
                  className="fb-slide-up-1"
                  disabled={disabled}
                  onClick={() =>
                    patchStyle({
                      color: suggestReadableShade(
                        selected.color,
                        selected.sectionBackgroundColor,
                        minReadableContrast,
                      ),
                    })
                  }
                  type="button"
                >
                  Use a readable shade
                </button>
              ) : null}
            </div>
          ) : null}
        </section>
      ) : null}

      <ElementTypeControls
        onPatchAttr={patchAttr}
        onUpdateSlideHtml={onUpdateSlideHtml}
        readOnly={readOnly}
        selected={selected}
        slide={slide}
      />

      <section className="fb-slides-prop-group">
        <h4>Appearance</h4>
        <div className="fb-slides-prop-grid-2">
          <label className="fb-slides-field">
            <span>Fill</span>
            <div
              className="fb-slides-color-input"
              data-empty={selected.backgroundColor === 'transparent'}
            >
              <input
                disabled={disabled}
                onChange={(e) => patchStyle({ backgroundColor: e.target.value })}
                type="color"
                value={
                  selected.backgroundColor === 'transparent' ? '#ffffff' : selected.backgroundColor
                }
              />
              {selected.backgroundColor === 'transparent' ? (
                <span>None</span>
              ) : (
                <button
                  className="fb-slide-up-1"
                  type="button"
                  disabled={disabled}
                  onClick={() => patchStyle({ backgroundColor: 'transparent' })}
                >
                  Clear
                </button>
              )}
            </div>
          </label>
          <label className="fb-slides-field">
            <span>Opacity (%)</span>
            <input
              disabled={disabled}
              max={100}
              min={0}
              onChange={(e) =>
                patchStyle({ opacity: String(Number.parseInt(e.target.value, 10) / 100) })
              }
              type="number"
              value={selected.opacity}
            />
          </label>
        </div>
        <div className="fb-slides-prop-grid-2">
          <label className="fb-slides-field">
            <span>Radius (px)</span>
            <input
              disabled={disabled}
              max={256}
              min={0}
              onChange={(e) => patchStyle({ borderRadius: `${e.target.value}px` })}
              type="number"
              value={selected.borderRadius}
            />
          </label>
          <label className="fb-slides-field">
            <span>Border (px)</span>
            <input
              disabled={disabled}
              max={32}
              min={0}
              onChange={(e) =>
                patchStyle({
                  border:
                    Number.parseInt(e.target.value, 10) > 0
                      ? `${e.target.value}px solid ${selected.borderColor}`
                      : 'none',
                })
              }
              type="number"
              value={selected.borderWidth}
            />
          </label>
        </div>
      </section>

      <section className="fb-slides-prop-group">
        <h4>Align &amp; Arrange</h4>
        <div className="fb-slides-btn-row">
          {ALIGNMENTS.map(([alignment, label, title]) => (
            <button
              className="fb-slide-up-1"
              disabled={disabled}
              key={alignment}
              onClick={() => alignToSlide(alignment)}
              title={title}
              type="button"
            >
              {label}
            </button>
          ))}
        </div>
        <div className="fb-slides-btn-row">
          {LAYERS.map(([direction, label, title]) => (
            <button
              className="fb-slide-up-1"
              disabled={disabled}
              key={direction}
              onClick={() => handleZOrder(direction)}
              title={title}
              type="button"
            >
              {label}
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
