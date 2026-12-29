'use client';

import { useNearView } from '@frogbotai/ui';

import { slideDimensions, type SlideRecord, type SlidesDeck } from '../schema.js';
import { SlideCanvas } from './SlideCanvas.js';

export type SlideThumbnailProps = {
  deck: SlidesDeck;
  /** The scrolling list the thumbnail sits in. */
  root: Element | null;
  slide: SlideRecord;
};

/** A slide in the rail or grid, drawn once it first comes near the part of the list in view. */
export function SlideThumbnail({ deck, root, slide }: SlideThumbnailProps) {
  const { near, ref } = useNearView<HTMLDivElement>(root);
  const { width, height } = slideDimensions(deck.size);

  return (
    <div ref={ref} style={{ aspectRatio: `${width} / ${height}` }}>
      {near ? (
        <SlideCanvas
          css={deck.css}
          faces={deck.faces}
          mode="thumbnail"
          size={deck.size}
          slide={slide}
        />
      ) : null}
    </div>
  );
}
