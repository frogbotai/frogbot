'use client';

import './MediaGallery.css';

import { Button } from '@frogbotai/ui';
import type { ArtifactViewProps } from '@frogbotai/ui/chat/artifacts';
import { type KeyboardEvent, useRef, useState } from 'react';

import { type Item, itemKey, useChoiceFor } from './choices.js';
import { useChoose } from './ChooseMediaCard.js';
import { FileMedia } from './FileMedia.js';

type Content = { items: Item[] };

function itemsOf(content: unknown): Item[] {
  const items = (content as { items?: unknown } | undefined)?.items;

  if (!Array.isArray(items)) return [];

  return items.flatMap((item: Partial<Item> | undefined) =>
    item &&
    typeof item.collection === 'string' &&
    (typeof item.id === 'string' || typeof item.id === 'number')
      ? [{ ...item, collection: item.collection, id: item.id, alt: item.alt ?? '' }]
      : [],
  );
}

const RAIL_KEYS: Record<string, (index: number, count: number) => number> = {
  ArrowRight: (index, count) => Math.min(count - 1, index + 1),
  ArrowLeft: (index) => Math.max(0, index - 1),
  Home: () => 0,
  End: (_, count) => count - 1,
};

function UseThis({ index, item }: { index: number; item: Item }) {
  const { pressed, choose } = useChoose(useChoiceFor(item));

  if (!choose) return null;

  return (
    <Button
      aria-busy={pressed !== undefined}
      aria-label={`Use option ${index + 1}`}
      disabled={pressed !== undefined}
      size="sm"
      onClick={() => choose(item)}
    >
      {pressed ? 'Using…' : 'Use this'}
    </Button>
  );
}

function Tile({ index, item }: { index: number; item: Item }) {
  return (
    <figure className="fb-media-gallery__tile">
      <div className="fb-media-gallery__stage">
        <FileMedia
          alt={item.alt || `Option ${index + 1}`}
          className="fb-media-gallery__media"
          file={item}
        />
      </div>
      <figcaption className="fb-media-gallery__caption">
        <span className="fb-media-gallery__label">
          <strong>Option {index + 1}</strong>
          {item.alt ? <span dir="auto"> · {item.alt}</span> : null}
        </span>
        <UseThis index={index} item={item} />
      </figcaption>
    </figure>
  );
}

/**
 * The `media-gallery` artifact: one file large with a rail of the others, or every file side by
 * side to compare. While the agent waits on `choose_media` for these files, each has **Use this**.
 */
export function MediaGallery({ content }: ArtifactViewProps<Content>) {
  const items = itemsOf(content);
  const [chosen, setChosen] = useState(0);
  const [comparing, setComparing] = useState(false);
  const rail = useRef<HTMLDivElement>(null);
  const selected = Math.min(chosen, Math.max(0, items.length - 1));

  if (items.length === 0) {
    return (
      <div aria-busy className="fb-media-gallery fb-media-gallery--empty" role="status">
        Loading images…
      </div>
    );
  }

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const move = RAIL_KEYS[event.key];
    if (!move) return;

    event.preventDefault();
    const next = move(selected, items.length);

    setChosen(next);
    rail.current?.querySelectorAll<HTMLButtonElement>('button')[next]?.focus();
  };

  return (
    <div className="fb-media-gallery" data-view={comparing ? 'compare' : 'preview'}>
      {items.length > 1 ? (
        <div aria-label="View" className="fb-media-gallery__views" role="group">
          <button
            aria-pressed={!comparing}
            className="fb-media-gallery__view fb-slide-none"
            type="button"
            onClick={() => setComparing(false)}
          >
            Preview
          </button>
          <button
            aria-pressed={comparing}
            className="fb-media-gallery__view fb-slide-none"
            type="button"
            onClick={() => setComparing(true)}
          >
            Compare
          </button>
        </div>
      ) : null}
      {comparing ? (
        <div className="fb-media-gallery__grid">
          {items.map((item, index) => (
            <Tile key={itemKey(item)} index={index} item={item} />
          ))}
        </div>
      ) : (
        <>
          <Tile key={itemKey(items[selected])} index={selected} item={items[selected]} />
          {items.length > 1 ? (
            <div ref={rail} aria-label="Options" className="fb-media-gallery__rail" role="group">
              {items.map((item, index) => (
                <button
                  key={itemKey(item)}
                  aria-label={`Show option ${index + 1}`}
                  aria-pressed={index === selected}
                  className="fb-media-gallery__thumb fb-slide-none"
                  tabIndex={index === selected ? 0 : -1}
                  type="button"
                  onClick={() => setChosen(index)}
                  onKeyDown={onKeyDown}
                >
                  <FileMedia alt="" className="fb-media-gallery__thumb-media" file={item} />
                </button>
              ))}
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
