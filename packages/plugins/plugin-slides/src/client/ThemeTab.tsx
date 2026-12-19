'use client';

import { useMemo } from 'react';

import type { SlidesDeck } from '../schema.js';
import {
  applyThemeLook,
  CURATED_GOOGLE_FONTS,
  extractDeckColors,
  replaceDeckColor,
  replaceDeckFont,
  SLIDE_THEMES,
} from '../themes.js';

export type ThemeTabProps = {
  deck: SlidesDeck;
  readOnly: boolean;
  onUpdateDeck: (nextDeck: SlidesDeck) => void;
};

/** Theme tab inside the Slide Inspector: curated looks, deck-wide color replacement, and heading/body fonts. */
export function ThemeTab({ deck, readOnly, onUpdateDeck }: ThemeTabProps) {
  const { colors: deckColors, tooMany: tooManyColors } = useMemo(
    () => extractDeckColors(deck),
    [deck],
  );

  return (
    <div className="fb-slides-theme-tab">
      <section className="fb-slides-prop-group">
        <h4>Looks</h4>
        <p className="fb-slides-prop-hint">
          Pick a look to restyle deck colors and typography across every slide.
        </p>
        <div className="fb-slides-theme-grid">
          {SLIDE_THEMES.map((theme) => (
            <button
              className="fb-slides-theme-card fb-slide-up-1"
              disabled={readOnly}
              key={theme.id}
              onClick={() => onUpdateDeck(applyThemeLook(deck, theme))}
              title={theme.description}
              type="button"
            >
              <span className="fb-slides-theme-card__swatches">
                <i style={{ background: theme.palette.bg }} />
                <i style={{ background: theme.palette.bgDark }} />
                <i style={{ background: theme.palette.accent }} />
                <i style={{ background: theme.palette.ink }} />
              </span>
              <span className="fb-slides-theme-card__name">{theme.name}</span>
              <span className="fb-slides-theme-card__fonts">
                {theme.displayFont.family} · {theme.bodyFont.family}
              </span>
            </button>
          ))}
        </div>
      </section>

      <section className="fb-slides-prop-group">
        <h4>Deck colors</h4>
        {tooManyColors ? (
          <p className="fb-slides-prop-warning">
            This presentation has more than 512 different colors, too many for this tab. Ask the
            agent to restyle it instead.
          </p>
        ) : deckColors.length === 0 ? (
          <p className="fb-slides-prop-hint">No explicit hex colors detected in this deck.</p>
        ) : (
          <div className="fb-slides-color-list">
            {deckColors.slice(0, 24).map(({ hex, count }) => (
              <label className="fb-slides-color-row" key={hex}>
                <input
                  aria-label={`Replace ${hex}`}
                  disabled={readOnly}
                  onChange={(e) => onUpdateDeck(replaceDeckColor(deck, hex, e.target.value))}
                  type="color"
                  value={hex}
                />
                <span className="fb-slides-color-row__hex">{hex}</span>
                <span className="fb-slides-color-row__count">
                  {count} {count === 1 ? 'use' : 'uses'}
                </span>
              </label>
            ))}
          </div>
        )}
      </section>

      <section className="fb-slides-prop-group">
        <h4>Fonts</h4>
        <label className="fb-slides-field">
          <span>Headings</span>
          <select
            disabled={readOnly}
            onChange={(e) => {
              const face = CURATED_GOOGLE_FONTS.find((f) => f.family === e.target.value);

              if (face) onUpdateDeck(replaceDeckFont(deck, 'display', face));
            }}
            value=""
          >
            <option value="">Choose heading font…</option>
            {CURATED_GOOGLE_FONTS.map((face) => (
              <option key={face.family} value={face.family}>
                {face.family}
              </option>
            ))}
          </select>
        </label>
        <label className="fb-slides-field">
          <span>Body</span>
          <select
            disabled={readOnly}
            onChange={(e) => {
              const face = CURATED_GOOGLE_FONTS.find((f) => f.family === e.target.value);

              if (face) onUpdateDeck(replaceDeckFont(deck, 'body', face));
            }}
            value=""
          >
            <option value="">Choose body font…</option>
            {CURATED_GOOGLE_FONTS.map((face) => (
              <option key={face.family} value={face.family}>
                {face.family}
              </option>
            ))}
          </select>
        </label>
      </section>
    </div>
  );
}
