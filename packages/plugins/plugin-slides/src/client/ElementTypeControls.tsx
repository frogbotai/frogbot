'use client';

import { mutateTableElement } from '../html-patch.js';
import { SLIDE_ICON_NAMES } from '../icons.js';
import { ALLOWED_SHAPE_KINDS } from '../sanitizer.js';
import type { SlideRecord } from '../schema.js';
import type { SelectedElementInfo } from './canvas-geometry.js';

export type ElementTypeControlsProps = {
  slide: SlideRecord;
  selected: SelectedElementInfo;
  readOnly: boolean;
  onPatchAttr: (attrs: Record<string, string | null>) => void;
  onUpdateSlideHtml: (nextHtml: string) => void;
};

/** Context-specific controls for shapes, icons, connectors, tables, and images inside the inspector. */
export function ElementTypeControls({
  slide,
  selected,
  readOnly,
  onPatchAttr,
  onUpdateSlideHtml,
}: ElementTypeControlsProps) {
  return (
    <>
      {selected.isShape ? (
        <section className="fb-slides-prop-group">
          <h4>Shape</h4>
          <label className="fb-slides-field">
            <span>Kind</span>
            <select
              disabled={readOnly || selected.locked}
              onChange={(e) => onPatchAttr({ kind: e.target.value })}
              value={selected.shapeKind ?? 'rect'}
            >
              {ALLOWED_SHAPE_KINDS.map((kind) => (
                <option key={kind} value={kind}>
                  {kind}
                </option>
              ))}
            </select>
          </label>
        </section>
      ) : null}

      {selected.isIcon ? (
        <section className="fb-slides-prop-group">
          <h4>Icon</h4>
          <label className="fb-slides-field">
            <span>Symbol</span>
            <select
              disabled={readOnly || selected.locked}
              onChange={(e) => onPatchAttr({ name: e.target.value })}
              value={selected.iconName ?? 'Star'}
            >
              {SLIDE_ICON_NAMES.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        </section>
      ) : null}

      {selected.isConnector ? (
        <section className="fb-slides-prop-group">
          <h4>Connector</h4>
          <div className="fb-slides-prop-grid-2">
            <label className="fb-slides-field">
              <span>Route</span>
              <select
                disabled={readOnly || selected.locked}
                onChange={(e) => onPatchAttr({ route: e.target.value })}
                value={selected.connectorRoute ?? 'straight'}
              >
                <option value="straight">Straight</option>
                <option value="elbow">Elbow</option>
                <option value="hv">Horizontal-Vertical</option>
                <option value="vh">Vertical-Horizontal</option>
              </select>
            </label>
            <label className="fb-slides-field">
              <span>Arrowhead</span>
              <select
                disabled={readOnly || selected.locked}
                onChange={(e) => onPatchAttr({ head: e.target.value })}
                value={selected.connectorHead ?? 'end'}
              >
                <option value="end">End</option>
                <option value="both">Both</option>
                <option value="none">None</option>
              </select>
            </label>
          </div>
        </section>
      ) : null}

      {selected.isTable ? (
        <section className="fb-slides-prop-group">
          <h4>Table</h4>
          <div className="fb-slides-btn-row">
            <button
              className="fb-slide-up-1"
              disabled={readOnly || selected.locked}
              onClick={() =>
                onUpdateSlideHtml(mutateTableElement(slide.html, selected.path, 'add-row'))
              }
              type="button"
            >
              + Row
            </button>
            <button
              className="fb-slide-up-1"
              disabled={readOnly || selected.locked}
              onClick={() =>
                onUpdateSlideHtml(mutateTableElement(slide.html, selected.path, 'delete-row'))
              }
              type="button"
            >
              − Row
            </button>
            <button
              className="fb-slide-up-1"
              disabled={readOnly || selected.locked}
              onClick={() =>
                onUpdateSlideHtml(mutateTableElement(slide.html, selected.path, 'add-col'))
              }
              type="button"
            >
              + Col
            </button>
            <button
              className="fb-slide-up-1"
              disabled={readOnly || selected.locked}
              onClick={() =>
                onUpdateSlideHtml(mutateTableElement(slide.html, selected.path, 'delete-col'))
              }
              type="button"
            >
              − Col
            </button>
          </div>
        </section>
      ) : null}

      {selected.isImage ? (
        <section className="fb-slides-prop-group">
          <h4>Image</h4>
          <label className="fb-slides-field">
            <span>Alt text</span>
            <input
              disabled={readOnly || selected.locked}
              onChange={(e) => onPatchAttr({ alt: e.target.value })}
              placeholder="Describe this image…"
              type="text"
              value={selected.alt ?? ''}
            />
          </label>
        </section>
      ) : null}
    </>
  );
}
