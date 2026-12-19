'use client';

import { patchElementStyles } from '../html-patch.js';
import { SLIDE_LAYOUTS, type SlideLayoutId } from '../layouts.js';
import {
  isSlideSkipped,
  type SlideRecord,
  type SlidesDeck,
  type SlideSize,
  type SlideTransition,
} from '../schema.js';
import type { SelectedElementInfo } from './canvas-geometry.js';
import { ElementInspector } from './ElementInspector.js';
import { ThemeTab } from './ThemeTab.js';

export type InspectorTab = 'properties' | 'theme';

export type InspectorProps = {
  tab: InspectorTab;
  onTabChange: (tab: InspectorTab) => void;
  deck: SlidesDeck;
  slide: SlideRecord;
  slideIndex: number;
  selected: SelectedElementInfo | null;
  readOnly: boolean;
  onUpdateDeck: (nextDeck: SlidesDeck) => void;
  onUpdateSlideHtml: (nextHtml: string) => void;
  onUpdateSlideMeta: (patch: Partial<SlideRecord>) => void;
  onApplyLayout: (layoutId: SlideLayoutId) => void;
  onDuplicateElement: () => void;
  onDeleteElement: () => void;
  onSelectPathAfterReorder: (nextHtml: string, nextPath: string | null) => void;
  onAskAgentAboutSelection?: () => void;
  onClose: () => void;
};

/** Right-side Slide Inspector combining slide/element Properties and deck-wide Theme controls. */
export function Inspector({
  tab,
  onTabChange,
  deck,
  slide,
  slideIndex,
  selected,
  readOnly,
  onUpdateDeck,
  onUpdateSlideHtml,
  onUpdateSlideMeta,
  onApplyLayout,
  onDuplicateElement,
  onDeleteElement,
  onSelectPathAfterReorder,
  onAskAgentAboutSelection,
  onClose,
}: InspectorProps) {
  return (
    <aside aria-label="Slide inspector" className="fb-slides-inspector">
      <div className="fb-slides-inspector__header">
        <div className="fb-slides-inspector__tabs" role="tablist">
          <button
            aria-selected={tab === 'properties'}
            className={`fb-slide-up-1 ${tab === 'properties' ? 'is-active' : ''}`}
            onClick={() => onTabChange('properties')}
            role="tab"
            type="button"
          >
            Properties
          </button>
          <button
            aria-selected={tab === 'theme'}
            className={`fb-slide-up-1 ${tab === 'theme' ? 'is-active' : ''}`}
            onClick={() => onTabChange('theme')}
            role="tab"
            type="button"
          >
            Theme
          </button>
        </div>
        <button
          aria-label="Hide properties panel"
          className="fb-slides-icon-btn fb-slide-up-1"
          onClick={onClose}
          title="Hide panel (⌘\)"
          type="button"
        >
          ×
        </button>
      </div>

      <div className="fb-slides-inspector__body">
        {tab === 'theme' ? (
          <ThemeTab deck={deck} onUpdateDeck={onUpdateDeck} readOnly={readOnly} />
        ) : !selected ? (
          <div className="fb-slides-slide-props">
            <section className="fb-slides-prop-group">
              <h4>Slide {slideIndex + 1}</h4>
              <label className="fb-slides-field">
                <span>Background</span>
                <div className="fb-slides-color-input">
                  <input
                    disabled={readOnly}
                    onChange={(e) =>
                      onUpdateSlideHtml(
                        patchElementStyles(slide.html, '', { background: e.target.value }),
                      )
                    }
                    type="color"
                    value="#f8f7f4"
                  />
                  <button
                    className="fb-slide-up-1"
                    disabled={readOnly}
                    onClick={() =>
                      onUpdateSlideHtml(patchElementStyles(slide.html, '', { background: null }))
                    }
                    type="button"
                  >
                    Use theme
                  </button>
                </div>
              </label>

              <label className="fb-slides-field">
                <span>Transition</span>
                <select
                  disabled={readOnly}
                  onChange={(e) =>
                    onUpdateSlideMeta({ transition: e.target.value as SlideTransition })
                  }
                  value={slide.transition ?? 'none'}
                >
                  <option value="none">None</option>
                  <option value="fade">Fade</option>
                  <option value="push">Push</option>
                  <option value="magic">Magic move</option>
                </select>
              </label>

              <label className="fb-slides-field">
                <span>Aspect ratio</span>
                <select
                  disabled={readOnly}
                  onChange={(e) => onUpdateDeck({ ...deck, size: e.target.value as SlideSize })}
                  value={deck.size ?? '16:9'}
                >
                  <option value="16:9">Widescreen 16:9 (1920×1080)</option>
                  <option value="4:3">Standard 4:3 (1440×1080)</option>
                </select>
              </label>

              <label className="fb-slides-checkbox">
                <input
                  checked={isSlideSkipped(slide)}
                  disabled={readOnly}
                  onChange={(e) => onUpdateSlideMeta({ skipped: e.target.checked })}
                  type="checkbox"
                />
                <span>Skip slide (left out of Present, export, and print)</span>
              </label>

              <div className="fb-slides-btn-row">
                <button
                  className="fb-slide-up-1"
                  disabled={readOnly || deck.cover === slide.id}
                  onClick={() => onUpdateDeck({ ...deck, cover: slide.id })}
                  type="button"
                >
                  {deck.cover === slide.id ? 'Cover thumbnail ✓' : 'Set as thumbnail'}
                </button>
              </div>
            </section>

            <section className="fb-slides-prop-group">
              <h4>Change layout</h4>
              <div className="fb-slides-layout-chips">
                {SLIDE_LAYOUTS.map((layout) => (
                  <button
                    className="fb-slide-up-1"
                    disabled={readOnly}
                    key={layout.id}
                    onClick={() => onApplyLayout(layout.id)}
                    title={layout.description}
                    type="button"
                  >
                    {layout.label}
                  </button>
                ))}
              </div>
            </section>
          </div>
        ) : (
          <ElementInspector
            deck={deck}
            onAskAgentAboutSelection={onAskAgentAboutSelection}
            onDeleteElement={onDeleteElement}
            onDuplicateElement={onDuplicateElement}
            onSelectPathAfterReorder={onSelectPathAfterReorder}
            onUpdateDeck={onUpdateDeck}
            onUpdateSlideHtml={onUpdateSlideHtml}
            readOnly={readOnly}
            selected={selected}
            slide={slide}
          />
        )}
      </div>
    </aside>
  );
}
